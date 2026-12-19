import { expect, test, type Page } from '@playwright/test';

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-17T10:00:00Z'));
  await page.goto('/demo');
  await tab(page, 'Notebooks');
});

test('filters notebooks within the scope and opens a run from the selected source', async ({ page }) => {
  const filters = page.getByRole('group', { name: 'Filter notebooks' });
  const detail = page.getByRole('region', { name: 'Notebook details' });
  const books = page.getByRole('list', { name: 'Linked to this plan' });
  await expect(filters.getByRole('button', { name: 'All 5' })).toHaveAttribute('aria-pressed', 'true');
  await filters.getByRole('button', { name: 'Restore tests 1' }).press('Enter');
  await expect(books.locator('.item-button')).toHaveCount(1);
  await expect(detail).toContainText('RetailLake_Test');
  await expect(detail.getByRole('button', { name: 'Schedule', exact: true })).toHaveCount(0);

  await filters.getByRole('button', { name: 'Backups 3' }).click();
  const orders = books.getByRole('button', { name: /orders\.parquet/ });
  const name = await orders.locator('.book-name').innerText();
  await orders.press('Space');
  await expect(orders).toHaveAttribute('aria-pressed', 'true');
  await expect(detail.getByRole('heading', { level: 2 })).toHaveText(name);
  await expect(detail.getByText('Files/miniTPCH/orders.parquet', { exact: true })).toBeVisible();
  const failed = detail
    .getByRole('list', { name: 'Recent notebook runs, UTC' })
    .getByRole('button', { name: /06:55 UTC.*Failed/ });
  await failed.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('storage access denied');
  await page.keyboard.press('Escape');
  await expect(failed).toBeFocused();

  await page.getByRole('radio', { name: 'All workspace' }).check();
  await filters.getByRole('button', { name: 'Outside the plan 2' }).click();
  await page.getByRole('searchbox', { name: 'Find a notebook' }).fill('forecast');
  await expect(filters.getByRole('button', { name: 'Outside the plan 1' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(filters.getByRole('button', { name: 'Backups 0' })).toBeVisible();
  await expect(detail.getByRole('heading', { level: 2 })).toHaveText('Retail forecast');
  await expect(books.locator('.item-button')).toHaveCount(0);
});

test('schedule status and search filter both the list and the week as triggers change', async ({ page }) => {
  await tab(page, 'Schedules');
  const filters = page.getByRole('group', { name: 'Filter schedules by status' });
  const list = page.locator('.master .schedule-list');
  const week = page.getByRole('table', { name: 'Upcoming schedules, UTC' });
  const orders = list
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Order files' }) });
  await expect(orders.getByRole('time')).toHaveAttribute('datetime', '2026-06-17T12:30:00.000Z');
  await expect(orders.getByRole('img', { name: 'Mon, Wed, Fri', exact: true })).toBeVisible();
  await orders.getByRole('switch').click();
  await filters.getByRole('button', { name: 'Paused 1' }).click();
  await expect(list.getByRole('heading')).toHaveText(['Order files']);
  await expect(orders.getByRole('time')).toHaveCount(0);
  await expect(week.locator('.event')).toHaveCount(0);
  await expect(page.locator('.week .next-runs')).toHaveCount(0);

  await filters.getByRole('button', { name: 'Draft 1' }).press('Enter');
  await expect(list.getByRole('heading')).toHaveText(['Weekend rehearsal']);
  await expect(week.locator('.event')).toHaveCount(1);
  await expect(week.locator('.event.draft')).toContainText('Weekend rehearsal');
  await filters.getByRole('button', { name: 'Active 2' }).click();
  await expect(week.locator('.event.draft')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Find a schedule' }).fill('Evening');
  await expect(filters.getByRole('button', { name: 'Active 1' })).toHaveAttribute('aria-pressed', 'true');
  await expect(list.getByRole('heading')).toHaveText(['Evening tables']);
  await expect(week.locator('.event.active')).toHaveCount(7);
  await expect(page.locator('.week .next-runs small')).toHaveText(Array(3).fill('Evening tables'));
  await week.getByRole('button').first().click();
  await expect(page.getByRole('textbox', { name: 'Schedule name' })).toHaveValue('Evening tables');
  await page.keyboard.press('Escape');
  await filters.getByRole('button', { name: 'Paused 0' }).click();
  await expect(page.getByText('No matching schedules.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('searchbox', { name: 'Find a schedule' })).toBeFocused();
  await expect(list.getByRole('heading')).toHaveCount(4);
  await expect(week.locator('.event.draft')).toHaveCount(1);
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
  await expect(page.getByRole('radio', { name: 'All workspace' })).toBeChecked();
  await expect(detail).toContainText('External notebook');
  await page.getByRole('button', { name: 'Switch theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('radio', { name: 'PRA notebooks' }).check();
  await expect(detail).toContainText('Run history');
  await expect(page.getByRole('list', { name: 'Other workspace notebooks' })).not.toContainText(
    'Retail forecast'
  );
  for (const name of ['Notebooks', 'Schedules']) {
    await tab(page, name);
    await expect(page.getByRole('tabpanel', { name })).toContainText('UTC');
    const overflow = await page
      .locator('.master, .view-filters, .catalog-results, .schedule-list, .book-detail, .week')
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
