import { expect, test, type Page } from '@playwright/test';

const dialog = (page: Page) => page.getByRole('dialog').last();
const action = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true });

async function executions(page: Page, query = '') {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === 'GET' ? route.continue() : route.abort();
  });
  await page.goto('/demo' + query);
  await page.getByRole('tab', { name: 'Executions', exact: true }).click();
  await expect(page.locator('.jobs tbody tr')).toHaveCount(12);
}

test('distinguishes verified bytes from a missing journal without enabling restore', async ({ page }) => {
  await executions(page, '?journalError');
  await page.getByRole('button', { name: 'Review copy', exact: true }).click();
  await expect(dialog(page)).toContainText('48/48', { timeout: 1400 });
  await expect(dialog(page)).toContainText('Journal not confirmed');
  await expect(dialog(page)).toContainText('All files matched');
  await expect(dialog(page)).not.toContainText('Missing or unsupported versions');
  await expect(action(page, 'Test restore')).toHaveCount(0);
  await expect(action(page, 'Retry failed items')).toHaveCount(0);
});

test('shows measured file differences and reviews only the failed source before retrying', async ({
  page,
}) => {
  await executions(page);
  await page.getByRole('button', { name: 'Review copy', exact: true }).click();
  await expect(dialog(page).getByRole('img', { name: 'Total: 47/48 files verified' })).toBeVisible();
  await expect(dialog(page)).toContainText('1 file not verified');
  await expect(dialog(page)).toContainText('Omissions 1');
  await expect(dialog(page)).toContainText('Errors 0');
  await expect(action(page, 'Test restore')).toHaveCount(0);
  await action(page, 'Retry failed items').click();
  await expect(dialog(page).locator('.transfer-review li')).toHaveCount(1);
  await expect(dialog(page).locator('.transfer-review')).toContainText('yellow_tripdata');
  await action(page, 'Cancel retry').click();
  await action(page, 'Retry failed items').click();
  await action(page, 'Run selective retry').click();
  await expect(page.locator('.jobs tbody tr')).toHaveCount(13);
  await expect(page.locator('.jobs tbody tr').first()).toContainText('PRA_Retry_');
});

test('resumes in place only after a simulation and a separate confirmation', async ({ page }) => {
  await executions(page, '?interrupted');
  await page
    .locator('.jobs tbody tr')
    .filter({ hasText: 'Restore test' })
    .getByRole('button', { name: /^Details / })
    .click();
  await action(page, 'Resume test').click();
  await expect(dialog(page).getByRole('combobox')).toHaveCount(0);
  await action(page, 'Simulate').click();
  await expect(dialog(page)).toContainText('Objects to create (1) · Recheck (4)');
  await expect(dialog(page)).toContainText('No data written.');
  await expect(dialog(page).locator('.transfer-list li')).toHaveCount(5);
  await action(page, 'Continue').click();
  await expect(dialog(page)).toContainText('Recovery lab / RetailLake_Test');
  await action(page, 'Back').click();
  await expect(page.locator('.jobs tbody tr')).toHaveCount(12);
  await action(page, 'Continue').click();
  await action(page, 'Resume verified transfers').click();
  await expect(page.locator('.jobs tbody tr')).toHaveCount(13);
  await expect(page.locator('.jobs tbody tr').first()).toContainText('Restore test');
});

test('only an exact exercise confirmation allows cleanup; historical evidence remains', async ({ page }) => {
  await executions(page);
  await page
    .locator('.jobs tbody tr')
    .filter({ hasText: 'Restore test' })
    .getByRole('button', { name: /^Details / })
    .click();
  await page.setViewportSize({ width: 320, height: 760 });
  await action(page, 'Review test cleanup').click();
  const review = dialog(page).locator('.transfer-review');
  await expect(review.locator('li')).toHaveCount(5);
  await expect(review).toContainText('Files/PRA_tests/');
  await expect(review).toContainText('Tables/dbo/pra_');
  const exercise = await review.locator('.fui-Field code').innerText();
  const field = review.getByRole('textbox', { name: 'Exercise ID' });
  await field.fill(exercise.slice(1));
  await expect(action(page, 'Delete test files')).toBeDisabled();
  await field.fill(exercise);
  await expect(action(page, 'Delete test files')).toBeEnabled();
  expect(await review.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
  await action(page, 'Delete test files').click();
  await expect(dialog(page)).toContainText('Verified test files removed.');
  await expect(dialog(page)).toContainText('Test files removed');
  await expect(action(page, 'Review test cleanup')).toHaveCount(0);
  await expect(action(page, 'Download receipt')).toBeVisible();
  await expect(page.locator('.jobs tbody tr')).toHaveCount(12);
});

test('Evidence stays readable at 320px with no recovery writes in read-only mode', async ({ page }) => {
  await executions(page, '?readonly');
  await page.getByRole('button', { name: 'Switch theme', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole('button', { name: 'Review copy', exact: true }).click();
  await expect(dialog(page).getByRole('img', { name: 'Total: 47/48 files verified' })).toBeVisible();
  await expect(dialog(page)).toContainText('1 file not verified');
  await expect(dialog(page)).toContainText('Run journal');
  await expect(action(page, 'Retry failed items')).toHaveCount(0);
  const overflow = await dialog(page)
    .locator('.integrity-summary, .transfer-list, .run-journal')
    .evaluateAll((nodes) =>
      nodes.filter((node) => node.scrollWidth > node.clientWidth + 2).map((node) => node.className)
    );
  expect(overflow).toEqual([]);
});
