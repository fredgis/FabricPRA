import { expect, test, type Page } from '@playwright/test';

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-17T10:00:00Z'));
  await page.goto('/demo');
  await tab(page, 'Notebooks');
});

test('keeps external notebooks read-only and supports keyboard row expansion in both scopes', async ({
  page,
}) => {
  const others = page.getByRole('list', { name: 'Other workspace notebooks' });
  await expect(others).toContainText('PRA_finance_archive');
  await expect(others).not.toContainText('Retail forecast');
  const expand = others.getByRole('button', { name: /^Expand PRA_finance_archive/ });
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(others.getByRole('button', { name: /^Collapse/ })).toHaveAttribute('aria-expanded', 'true');
  const detail = page.locator('.book-detail');
  await expect(detail).toContainText('PRA notebook outside this plan');
  await page.getByRole('radio', { name: 'All workspace' }).check();
  await others.getByRole('button', { name: /^Retail forecast/ }).click();
  await expect(detail).toContainText('External notebook');
  await expect(detail).toContainText('No Fabric schedules for this notebook.');
  await expect(detail.getByRole('button', { name: /Run|Schedule|Assign|Unlink/ })).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByRole('button', { name: 'Switch to French' }).click();
  await expect(page.getByRole('radio', { name: 'Tout l’espace' })).toBeChecked();
  await expect(detail).toContainText('Notebook externe');
  await page.getByRole('button', { name: 'Changer de thème' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('radio', { name: 'Notebooks PRA' }).check();
  await expect(detail).toContainText('Historique');
  await expect(page.getByRole('list', { name: 'Autres notebooks de l’espace' })).not.toContainText(
    'Retail forecast'
  );
  for (const name of ['Notebooks', 'Planifications']) {
    await tab(page, name);
    await expect(page.getByRole('tabpanel', { name })).toContainText('UTC');
    const overflow = await page
      .locator('.master, .book-detail, .week')
      .evaluateAll((elements) =>
        elements.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className)
      );
    expect(overflow).toEqual([]);
  }
});

test('creates only once from the filtered notebook and shares its exact UTC departures with the calendar', async ({
  page,
}) => {
  const filter = page.getByRole('searchbox', { name: 'Find a notebook' });
  const second = page.locator('.books .item-button').nth(1);
  const name = await second.locator('.book-name').innerText();
  await second.click();
  await filter.fill(name);
  const detail = page.locator('.book-detail');
  await expect(detail.locator('.run-strip time').first()).toHaveText(/\d\d:\d\d/);
  await detail.getByRole('button', { name: 'Schedule', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('RunNotebook');
  await expect(dialog).toContainText(name);
  await dialog.getByRole('textbox', { name: 'Schedule name' }).fill('Regional check');
  await dialog.getByLabel('Time (UTC)').fill('16:45');
  const preview = await dialog.locator('.occurrences span').allTextContents();
  expect(preview).toHaveLength(3);
  await dialog.getByRole('button', { name: 'Create schedule' }).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(dialog).toHaveCount(0);
  await expect(filter).toHaveValue(name);
  await expect(page.locator('.books .item-button[aria-pressed=true]')).toContainText(name);
  await expect(detail.getByRole('heading', { name: 'Regional check' })).toHaveCount(1);
  await tab(page, 'Schedules');
  await page.getByRole('searchbox', { name: 'Find a schedule' }).fill('Regional check');
  await expect(page.locator('.week .next-runs time')).toHaveText(preview);
  await expect(page.locator('.calendar .event.active')).toHaveCount(7);
  await page.getByRole('switch', { name: 'Enable Regional check' }).click();
  await expect(page.locator('.calendar .event')).toHaveCount(0);
  await expect(page.locator('.week .next-runs')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete Regional check' }).click();
  await expect(page.getByRole('dialog')).toContainText(name);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Regional check' })).toBeVisible();
  await tab(page, 'Notebooks');
  await expect(filter).toHaveValue(name);
  await expect(page.locator('.books .item-button[aria-pressed=true]')).toContainText(name);
  await expect(detail.getByRole('switch', { name: 'Enable Regional check' })).not.toBeChecked();
});
