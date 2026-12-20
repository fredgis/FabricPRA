import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import versions from '../../../../build/versions.json';

const errors = new WeakMap<Page, string[]>();
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pending = (page: Page) =>
  page.locator('header.ribbon').getByRole('button', { name: /^Pending requests:/ });
const loadSaved = (page: Page) => button(page, 'Load saved selection').click();
async function open(page: Page, query = '') {
  await page.goto('/demo' + query);
  await expect(page.getByText('Demo · sample data')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand FinanceLake' })).toBeVisible();
}
test.beforeEach(({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', (e) => messages.push(e.message));
  page.on('console', (entry) => {
    if (entry.type() === 'error') messages.push(entry.text().slice(0, 160));
  });
  page.on('request', (request) => {
    if (/https:\/\/(api\.fabric\.microsoft\.com|.*\.dfs\.)/.test(request.url()))
      messages.push('Demo requested tenant data');
  });
});
test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

test('opens a blank selection without forgetting the saved backup or its restore evidence', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-06-17T10:00:00Z'));
  await open(page);
  await expect(page.getByText('0 selected', { exact: true })).toBeVisible({ timeout: 1500 });
  await expect(button(page, 'Deploy')).toBeDisabled();
  await expect(button(page, 'Save')).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Storage account' })).toHaveValue('retailrecovery');
  await button(page, 'Expand Tables').click();
  await button(page, 'Expand dbo').click();
  await expect(page.getByRole('checkbox', { name: 't_region' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: 't_customer' }).check();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await tab(page, 'Executions');
  await expect(page.locator('.goal-reading strong')).toHaveText(['2 h 00 min', '23 min']);
  await tab(page, 'Configuration');
  await expect(page.getByRole('checkbox', { name: 't_customer' })).toBeChecked();
  await button(page, 'Discard').click();
  await button(page, 'Discard changes').click();
  await expect(page.getByText('0 selected', { exact: true })).toBeVisible();
  await loadSaved(page);
  await expect(page.getByText('5 selected', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 't_region' })).toBeChecked();
  await button(page, 'New notebook').click();
  await expect(page.getByText('0 selected', { exact: true })).toBeVisible();
});

test('selects the entire lakehouse, including collapsed schemas, without disturbing a second lakehouse', async ({
  page,
}) => {
  await open(page);
  await button(page, 'Expand FinanceLake').click();
  await expect(button(page, 'Select all in RetailLake')).toBeVisible({ timeout: 1500 });
  await button(page, 'Select all in FinanceLake').click();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Filter expanded folders' }).fill('region');
  await button(page, 'Select all in RetailLake').click();
  await expect(page.getByText('7 selected', { exact: true })).toBeVisible();
  await expect(page.locator('.sources')).toContainText('t_customer');
  await expect(page.locator('.sources')).toContainText('yellow_tripdata_2024-01');
  await expect(page.locator('.sources')).toContainText('Files');
  await button(page, 'Deselect all in RetailLake').click();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await expect(page.locator('.sources')).toContainText('costs');
  await button(page, 'Deselect all in FinanceLake').click();
  await expect(page.getByText('0 selected', { exact: true })).toBeVisible();
  await expect(button(page, 'Deploy')).toBeDisabled();
  await expect(button(page, 'Edit existing')).toBeEnabled({ timeout: 1500 });
  await loadSaved(page);
  await expect(page.getByText('5 selected', { exact: true })).toBeVisible();
});

test('keeps the same ribbon and deployment feedback across tabs without opening an unsolicited dialog', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-06-17T10:00:00Z') });
  await open(page, '?slowDeploy');
  await page.clock.pauseAt(new Date('2026-06-17T10:01:00Z'));
  await button(page, 'Select all in RetailLake').click();
  await button(page, 'Deploy').click();
  const ribbon = page.locator('header.ribbon');
  for (const name of ['Configuration', 'Executions', 'PRA Insights', 'Schedules', 'Notebooks']) {
    await tab(page, name);
    await expect(ribbon.getByRole('status')).toContainText('Deploying notebook', { timeout: 1500 });
    await expect(ribbon.getByRole('heading', { name: 'Backup for PRA Zone Manager' })).toBeVisible();
    for (const [i, label] of ['Home', 'View', 'Help'].entries()) {
      await expect(ribbon.getByRole('tab').nth(i)).toHaveAccessibleName(label);
    }
  }
  await tab(page, 'Help');
  await expect(ribbon.getByRole('status')).toContainText('Deploying notebook');
  await page.clock.fastForward(10000);
  await expect(ribbon.getByRole('status')).toContainText('Notebook deployed');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Notebooks' })).toHaveAttribute('aria-selected', 'true');
  await tab(page, 'Configuration');
  await button(page, 'New notebook').click();
  await button(page, 'Set schedule').click();
  await expect(page.getByRole('dialog')).toContainText('No job was started');
  await button(page, 'Create schedule').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, 'Load saved selection')).toBeVisible({ timeout: 1500 });
  await loadSaved(page);
  await expect(page.getByText('6 selected', { exact: true })).toBeVisible();
  await tab(page, 'View');
  await button(page, 'Session activity').click();
  await expect(page.getByRole('dialog')).toContainText('Deploying notebook');
  await page.keyboard.press('Escape');
});

test('opens About directly after Help and returns focus without changing either tab', async ({ page }) => {
  await open(page);
  const ribbon = page.locator('header.ribbon');
  await expect(ribbon.getByRole('tab')).toHaveCount(3);
  await tab(page, 'Help');
  await page.keyboard.press('Tab');
  const about = button(page, 'About');
  await expect(about).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'About FabricPRA' });
  const banner = dialog.getByRole('img', { name: /FabricPRA/ });
  await expect(banner).toBeVisible();
  await expect
    .poll(() => banner.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(dialog).toContainText(`Version ${versions.product}`);
  await expect(dialog).toContainText('Open source');
  for (const [name, path] of [
    ['GitHub repository', ''],
    ['MIT license', '/blob/main/LICENSE'],
    ['Releases', '/releases'],
    ['Issues', '/issues'],
  ]) {
    const link = dialog.getByRole('link', { name });
    await expect(link).toHaveAttribute('href', `https://github.com/fredgis/FabricPRA${path}`);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  await page.keyboard.press('Escape');
  await expect(about).toBeFocused();
  await expect(button(page, 'Open documentation')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Configuration' })).toHaveAttribute('aria-selected', 'true');
  await tab(page, 'Home');
  await button(page, 'Switch theme').click();
  await page.setViewportSize({ width: 320, height: 640 });
  await about.click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
  await page.keyboard.press('Escape');
  await expect(about).toBeFocused();
  await expect(ribbon.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
});

test('edits a linked notebook in Configuration, reviews the table diff and keeps the ID and schedule', async ({
  page,
}) => {
  await open(page);
  await expect(button(page, 'New notebook')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Edit existing').click();
  const notebook = page.getByRole('combobox', { name: 'Backup notebook' });
  const id = await notebook.inputValue();
  await expect(page.getByRole('checkbox', { name: 't_region' })).toBeChecked();
  await page.getByRole('checkbox', { name: 't_region' }).uncheck();
  await page.getByRole('checkbox', { name: 't_customer' }).check();
  await expect(button(page, 'Deploy')).toHaveCount(0);
  await button(page, 'Update notebook').click();
  const review = page.getByRole('dialog');
  await expect(review).toContainText('t_region');
  await expect(review).toContainText('t_customer');
  await expect(review).toContainText('Morning recovery point');
  await button(page, 'Cancel').click();
  await expect(page.getByRole('checkbox', { name: 't_customer' })).toBeChecked();
  await button(page, 'Update notebook').click();
  await button(page, 'Confirm update').click();
  await expect(review).toHaveCount(0);
  await expect(notebook).toHaveValue(id);
  await expect(button(page, 'Update notebook')).toBeDisabled();
  await tab(page, 'Notebooks');
  await expect(page.locator('.books>li')).toHaveCount(4);
  await expect(page.getByRole('switch', { name: 'Enable Morning recovery point' })).toBeChecked();
  await button(page, 'Edit configuration').click();
  await expect(notebook).toHaveValue(id);
  await expect(page.getByRole('checkbox', { name: 't_region' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 't_customer' })).toBeChecked();
  await button(page, 'New notebook').click();
  await expect(button(page, 'Deploy')).toBeVisible();
  await tab(page, 'Executions');
  await expect(page.locator('.jobs tbody tr')).toHaveCount(12);
});

test('selection, validation, deployment and a single explicit execution', async ({ page }) => {
  await open(page);
  await loadSaved(page);
  await page.getByRole('checkbox', { name: 't_customer' }).check();
  await expect(page.getByText('6 selected')).toBeVisible();
  const field = page.getByRole('textbox', { name: 'Storage account' });
  await field.fill('Not a storage account');
  await expect(button(page, 'Deploy')).toBeDisabled();
  await field.fill('sampleaccount');
  await button(page, 'Check access').click();
  await expect(page.getByText(/No connection was made/)).toBeVisible();
  await button(page, 'Save').click();
  await expect(button(page, 'Deploy')).toBeEnabled();
  await button(page, 'Deploy').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toContainText('No job was started');
  await button(page, 'Skip').click();
  await tab(page, 'Executions');
  await expect(page.getByText('12 results')).toBeVisible();
  await tab(page, 'Configuration');
  await button(page, 'Execute').click();
  await button(page, 'Run backup').click();
  await expect(pending(page)).toHaveAccessibleName('Pending requests: 1');
  await expect(page.getByText('13 results')).toBeVisible();
  await expect(pending(page)).toHaveCount(0, { timeout: 13000 });
  await expect(page.locator('.jobs tbody tr')).toHaveCount(13);
});

test('can deploy while monitoring without losing the schedule or a newer draft', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-06-17T10:00:00Z') });
  await open(page);
  await loadSaved(page);
  await page.clock.pauseAt(new Date('2026-06-17T10:01:00Z'));
  await button(page, 'Execute').click();
  await button(page, 'Run backup').click();
  await expect(pending(page)).toHaveAccessibleName('Pending requests: 1');
  await tab(page, 'Configuration');
  await expect(button(page, 'Execute')).toBeDisabled();
  await page.getByRole('checkbox', { name: 't_customer' }).check();
  await expect(button(page, 'Execute')).toBeEnabled();
  await button(page, 'Deploy').click();
  await button(page, 'Skip').click();
  await expect(pending(page)).toHaveAccessibleName('Pending requests: 1');
  await page.getByRole('textbox', { name: 'Folder path' }).fill('next-draft');
  await page.clock.fastForward(5500);
  await expect(pending(page)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Folder path' })).toHaveValue('next-draft');
  await expect(button(page, 'Execute')).toBeEnabled();
  await tab(page, 'Notebooks');
  await expect(page.locator('.books>li')).toHaveCount(5);
  await tab(page, 'Schedules');
  await expect(page.getByRole('switch', { name: 'Enable Morning recovery point' })).toBeChecked();
});

test('refreshes live execution state and starts B while A is monitored without reposting A', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-06-17T10:00:00Z') });
  await open(page);
  await loadSaved(page);
  await page.clock.pauseAt(new Date('2026-06-17T10:01:00Z'));
  const contentHeight = () => page.locator('#content').evaluate((el) => el.clientHeight);
  const initialHeight = await contentHeight();
  const requests = pending(page);
  await expect(requests).toHaveCount(0);
  await button(page, 'Execute').click();
  await button(page, 'Run backup').click();
  await expect(requests).toHaveAccessibleName('Pending requests: 1');
  await expect(button(page, 'Refresh')).toBeEnabled();
  await button(page, 'Refresh').click();
  const rows = page.locator('.jobs tbody tr');
  await expect(rows).toHaveCount(13);
  expect(await contentHeight()).toBe(initialHeight);
  const first = (await rows.first().locator('.run-id').getAttribute('title'))!;
  const firstName = await rows.first().locator('.book-name').innerText();
  await expect(rows.first()).toContainText('Queued');
  await page.clock.fastForward(1600);
  await tab(page, 'Notebooks');
  await expect(button(page, 'Run')).toBeDisabled();
  await page.locator('.books .item-button').nth(1).click();
  await button(page, 'Run').click();
  await button(page, 'Run backup').click();
  await expect(requests).toHaveCount(1);
  await expect(requests).toHaveAccessibleName('Pending requests: 2');
  await expect(requests).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(page.locator('.notification')).toHaveCount(0);
  const status = page.getByRole('combobox', { name: 'Filter by status' });
  await status.selectOption('queued');
  await button(page, 'Refresh RPO/RTO').click();
  await expect(rows).toHaveCount(1);
  expect(await contentHeight()).toBe(initialHeight);
  const second = (await rows.first().locator('.run-id').getAttribute('title'))!;
  const secondName = await rows.first().locator('.book-name').innerText();
  expect(second).not.toBe(first);
  await tab(page, 'Help');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(requests).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Pending requests' });
  const entries = dialog.getByRole('listitem');
  await expect(entries).toHaveCount(2);
  for (const [id, name, state] of [
    [first, firstName, 'Running'],
    [second, secondName, 'Queued'],
  ]) {
    const entry = entries.filter({ hasText: id });
    await expect(entry.locator('code')).toHaveText(id);
    await expect(entry).toContainText(name);
    await expect(entry).toContainText(state);
    await expect(entry.locator('time')).toHaveText('2026-06-17 10:01 UTC');
  }
  await expect(dialog.getByRole('button', { name: /Review request|Clear request/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.clock.runFor(32);
  await expect(requests).toBeFocused();
  await expect(button(page, 'Open documentation')).toBeVisible();
  await tab(page, 'Home');
  await page.clock.fastForward(3000);
  await button(page, 'Refresh').click();
  await expect(status).toHaveValue('queued');
  await expect(requests).toHaveAccessibleName('Pending requests: 1');
  await status.selectOption('');
  await expect(rows).toHaveCount(14);
  await requests.press('Space');
  await expect(entries).toHaveCount(1);
  await expect(entries.locator('code')).toHaveText(second);
  await expect(entries).toContainText('Running');
  await page.clock.fastForward(2200);
  await expect(dialog).toContainText('No pending requests.');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(requests).toHaveCount(0);
  await page.clock.runFor(32);
  await expect(page.getByRole('tab', { name: 'Executions' })).toBeFocused();
  expect(await contentHeight()).toBe(initialHeight);
  await expect(rows.nth(0)).toContainText('Verified');
  await expect(rows.nth(1)).toContainText('Verified');
});

test('upgrades an earlier generator on its existing notebook without changing the sources or trigger', async ({
  page,
}) => {
  await open(page);
  await button(page, 'Edit existing').click();
  const picker = page.getByRole('combobox', { name: 'Backup notebook' });
  await picker.selectOption({ index: 1 });
  const existing = await picker.inputValue();
  await expect(button(page, 'Upgrade notebook')).toBeEnabled({ timeout: 1600 });
  await button(page, 'Upgrade notebook').click();
  await expect(page.getByRole('dialog')).toContainText('RECOVERY.txt');
  await expect(page.getByRole('dialog')).toContainText('Order files');
  await button(page, 'Confirm update').click();
  await expect(picker).toHaveValue(existing);
  await expect(button(page, 'Update notebook')).toBeDisabled();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await tab(page, 'Schedules');
  await expect(page.getByRole('switch', { name: 'Enable Order files' })).toBeChecked();
  await tab(page, 'Executions');
  await expect(page.locator('.jobs tbody tr')).toHaveCount(12);
});

test('prepares a named-layout notebook alongside its v0.2 original without moving the existing trigger', async ({
  page,
}) => {
  await open(page);
  await tab(page, 'Notebooks');
  const original = page.locator('.books .item-button').nth(1);
  await original.click();
  const name = await original.locator('.book-name').innerText();
  await expect(page.getByRole('switch', { name: 'Enable Order files' })).toBeChecked();
  await button(page, 'Prepare new version').click({ timeout: 3500 });
  await expect(page.getByText('1 selected')).toBeVisible();
  await expect(page.locator('.code-view')).toContainText('Files/miniTPCH/orders.parquet');
  await button(page, 'Deploy').click();
  await button(page, 'Skip').click();
  await tab(page, 'Notebooks');
  await expect(page.locator('.books>li')).toHaveCount(5);
  await page.locator('.books .item-button').filter({ hasText: name }).click();
  await expect(page.getByRole('switch', { name: 'Enable Order files' })).toBeChecked();
});

test('keyboard navigation, empty and read-only plans, theme and language', async ({ page }) => {
  await open(page, '?empty');
  await expect(button(page, 'Execute')).toBeDisabled();
  await tab(page, 'Configuration');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Executions' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tabpanel', { name: 'Executions' })).toBeVisible();
  await expect(page.getByText('No execution reported')).toBeVisible();
  await open(page, '?readonly');
  await expect(page.getByText(/Read-only/)).toBeVisible();
  await loadSaved(page);
  await expect(page.getByRole('checkbox', { name: 't_region' })).toBeDisabled();
  await expect(button(page, 'Deploy')).toBeDisabled();
  await button(page, 'Switch theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const locale = button(page, 'Switch to French');
  if (await locale.count()) {
    const original = await page.locator('.explorer h2').innerText();
    await locale.click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('.explorer h2')).not.toHaveText(original);
    await page.locator('.preferences button').first().click();
  }
  await tab(page, 'Schedules');
  await expect(button(page, 'New schedule')).toHaveCount(0);
});

test('draft, assignment, shared schedule state, pause, edit and deletion', async ({ page }) => {
  await open(page);
  await tab(page, 'Schedules');
  await button(page, 'New schedule').click();
  await page.getByRole('textbox', { name: 'Schedule name' }).fill('Weekday test');
  await page.getByRole('combobox', { name: 'Repeat' }).selectOption('Weekly');
  await page.getByRole('checkbox', { name: 'Wed' }).check();
  await button(page, 'Save draft').click();
  await expect(page.getByRole('heading', { name: 'Weekday test' })).toBeVisible();
  await tab(page, 'Configuration');
  await loadSaved(page);
  await button(page, 'Deploy').click();
  await page.getByRole('radio', { name: 'Assign to an existing schedule' }).check();
  await page.getByRole('combobox', { name: 'Existing schedule' }).selectOption({ label: 'Weekday test' });
  await button(page, 'Assign schedule').click();
  await tab(page, 'Notebooks');
  const toggle = page.getByRole('switch', { name: 'Enable Weekday test' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await tab(page, 'Schedules');
  await button(page, 'Edit Weekday test').click();
  await page.getByRole('textbox', { name: 'Schedule name' }).fill('Paused exercise');
  await button(page, 'Save changes').click();
  await button(page, 'Delete Paused exercise').click();
  await expect(page.getByRole('dialog')).toContainText('removes the trigger');
  await button(page, 'Delete schedule').click();
  await expect(page.getByRole('heading', { name: 'Paused exercise' })).toHaveCount(0);
});

test('refreshes RPO and RTO in the open drawer, keeping unsaved targets and filters', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-17T10:00:00Z'));
  await open(page);
  await tab(page, 'Executions');
  const filter = page.getByRole('combobox', { name: 'Filter by status' });
  await filter.selectOption('partial');
  await button(page, 'Recovery objectives').click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toContainText('2 h 00 min');
  const target = drawer.getByRole('spinbutton', { name: 'RPO (min)' });
  await target.fill('85');
  await page.clock.setFixedTime(new Date('2026-06-17T10:05:00Z'));
  await drawer.getByRole('button', { name: 'Refresh RPO/RTO' }).click({ timeout: 4500 });
  await expect(drawer).toContainText('2 h 05 min');
  await expect(drawer).toContainText('23 min');
  await expect(drawer).toContainText('10:05:00 UTC');
  await expect(target).toHaveValue('85');
  await page.keyboard.press('Escape');
  await expect(filter).toHaveValue('partial');
  await button(page, 'Recovery objectives').click();
  await expect(drawer.getByRole('spinbutton', { name: 'RPO (min)' })).toHaveValue('60');
});

test('filter and inspect a partial job, export objectives and confirm an isolated exercise', async ({
  page,
}) => {
  await open(page);
  await tab(page, 'Executions');
  await expect(page.getByText('75%')).toBeVisible();
  await page.getByRole('combobox', { name: 'Filter by status' }).selectOption('partial');
  await expect(page.locator('.jobs tbody tr')).toHaveCount(1);
  await expect(page.getByText('No eligible copy in these results.')).toBeVisible();
  await button(page, 'Review copy').click();
  await expect(page.getByRole('dialog')).toContainText('47/48');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Test restore' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page, 'Review copy')).toBeFocused();
  await button(page, 'Clear').click();
  await button(page, 'Recovery objectives').click();
  await expect(page.getByRole('dialog')).toContainText('23 min');
  const download = page.waitForEvent('download');
  await button(page, 'JSON').click();
  expect((await download).suggestedFilename()).toMatch(/recovery.json/);
  await page.keyboard.press('Escape');
  await button(page, 'Test restore').click();
  await page.getByRole('combobox', { name: 'Recovery workspace' }).selectOption({ label: 'Recovery lab' });
  await page.getByRole('combobox', { name: 'Target lakehouse' }).selectOption({ label: 'RetailLake_Test' });
  await button(page, 'Simulate').click();
  await expect(page.getByRole('dialog')).toContainText('Objects to create (5)');
  await button(page, 'Continue').click();
  await expect(page.getByText('Confirm isolated restore')).toBeVisible();
  await button(page, 'Run restore test').click();
  await expect(pending(page)).toHaveAccessibleName('Pending requests: 1');
  await expect(page.getByText('13 results')).toBeVisible();
  await expect(pending(page)).toHaveCount(0, { timeout: 13000 });
  await expect(page.locator('.jobs tbody tr').first()).toContainText('Restore test');
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1024, height: 768 },
  { width: 1400, height: 850 },
]) {
  test(`responsive editor at ${viewport.width}px in both themes`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await button(page, 'Switch theme').click();
      for (const name of ['Configuration', 'Executions', 'PRA Insights', 'Schedules', 'Notebooks']) {
        await tab(page, name);
        await expect(page.getByRole('tabpanel', { name })).toBeVisible();
        await expect(page.getByRole('tabpanel', { name })).toContainText(
          name === 'Configuration'
            ? 'Selected sources'
            : name === 'Executions'
              ? 'Last successful backup'
              : name === 'PRA Insights'
                ? 'Backup outcomes'
                : name === 'Schedules'
                  ? 'Morning recovery point'
                  : 'Run history'
        );
        const overflow = await page.evaluate(() =>
          Array.from(
            document.querySelectorAll(
              'body,main,.content,.pane,.tree-search,.fields,.fields>.fui-Field,.builder-body,.nav,.ribbon,.toolbar,.comparison,.table-scroll,.master,.week,.book-detail'
            )
          )
            .filter((node) => node.scrollWidth - node.clientWidth > 2)
            .map((n) => n.className || n.tagName)
        );
        expect(overflow, `${name} ${theme}`).toEqual([]);
      }
    }
  });
}

test('host routing never substitutes samples for a connected item', async ({ page }) => {
  await page.goto('/PRAZoneConfig-editor/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  await expect(page.locator('body')).toContainText('Open this item in Microsoft Fabric');
  await page.goto('/close');
  await expect(page.getByRole('status')).toContainText('Return to Microsoft Fabric');
});

test('capture the built editor', async ({ page }) => {
  test.skip(!process.env.PRA_CAPTURE, 'Only regenerate public screenshots on request.');
  await page.clock.setFixedTime(new Date('2026-02-27T10:00:00Z'));
  const capture = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: resolve('..', '..', 'docs', 'images', name + '.png'),
      animations: 'disabled',
    });
  };
  await open(page);
  await expect(page.getByText('0 selected', { exact: true })).toBeVisible();
  await capture('new-notebook');
  await loadSaved(page);
  await expect(page.locator('.code-view')).toBeVisible();
  await capture('configuration');
  await button(page, 'Edit existing').click();
  await page.getByRole('checkbox', { name: 't_region' }).uncheck();
  await page.getByRole('checkbox', { name: 't_customer' }).check();
  await button(page, 'Update notebook').click();
  await expect(button(page, 'Confirm update')).toBeVisible();
  await capture('edit-notebook');
  await open(page, '?slowDeploy');
  await button(page, 'Select all in RetailLake').click();
  await button(page, 'Deploy').click();
  await tab(page, 'Executions');
  await expect(page.locator('header.ribbon').getByRole('status')).toContainText('Deploying notebook');
  await expect(page.locator('.goal-reading')).toHaveCount(2);
  await capture('deploying');
  await open(page);
  await tab(page, 'Executions');
  await expect(button(page, 'Review copy')).toBeVisible();
  await capture('executions');
  await button(page, 'Switch theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await capture('executions-dark');
  await button(page, 'Switch theme').click();
  await tab(page, 'View');
  await button(page, 'Show trends').click();
  await expect(page.locator('.age-plot')).toBeVisible();
  await capture('trends');
  await button(page, 'Hide trends').click();
  await tab(page, 'Home');
  await button(page, 'Recovery objectives').click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Refresh RPO/RTO' })).toBeVisible();
  await capture('objectives');
  await button(page, 'View copy').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Test restore' }).click();
  await expect(page.locator('.sheet[inert]')).toHaveCount(2);
  await capture('overlays');
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('dialog', { name: 'Execution details' }).getByRole('button', { name: 'Test restore' })
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button(page, 'View copy')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Review copy').click();
  await expect(page.getByRole('dialog')).toContainText('47/48');
  await capture('details');
  await page.keyboard.press('Escape');
  await button(page, 'Test restore').click();
  await page.getByRole('combobox', { name: 'Recovery workspace' }).selectOption({ label: 'Recovery lab' });
  await page.getByRole('combobox', { name: 'Target lakehouse' }).selectOption({ label: 'RetailLake_Test' });
  await button(page, 'Simulate').click();
  await expect(button(page, 'Continue')).toBeVisible();
  await capture('restore');
  await page.keyboard.press('Escape');
  await open(page, '?journalError');
  await tab(page, 'Executions');
  await button(page, 'Review copy').click();
  await expect(page.getByRole('dialog')).toContainText('Journal not confirmed');
  await capture('journal-error');
  await page.clock.setFixedTime(new Date('2026-02-28T19:00:00Z'));
  await open(page);
  await tab(page, 'Schedules');
  await expect(page.locator('.calendar .event').first()).toBeVisible();
  await expect(page.locator('.calendar .earlier-planned').first()).toBeVisible();
  await capture('schedules');
  await page.clock.setFixedTime(new Date('2026-02-27T10:00:00Z'));
  await open(page);
  await tab(page, 'Notebooks');
  await expect(page.getByText('Run history')).toBeVisible();
  await capture('notebooks');
  await button(page, 'About').click();
  await page
    .getByRole('dialog', { name: 'About FabricPRA' })
    .locator('img')
    .evaluateAll((images) => Promise.all(images.map((image) => (image as HTMLImageElement).decode())));
  await capture('about');
  await page.keyboard.press('Escape');
  await open(page);
  await loadSaved(page);
  await button(page, 'Execute').click();
  await button(page, 'Run backup').click();
  await tab(page, 'Notebooks');
  await page.locator('.books .item-button').nth(1).click();
  await button(page, 'Run').click();
  await button(page, 'Run backup').click();
  await page.clock.setFixedTime(new Date('2026-02-27T10:00:02Z'));
  await button(page, 'Refresh RPO/RTO').click();
  await expect(page.locator('.jobs tbody tr').nth(1)).toContainText('Running');
  await pending(page).click();
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(2);
  await capture('requests');
  await page.clock.setFixedTime(new Date('2026-02-27T10:00:00Z'));
  await page.goto('/demo?view=insights');
  await expect(page.getByRole('heading', { name: 'Backup outcomes' })).toBeVisible();
  await capture('insights');
  await button(page, 'By table').click();
  await button(page, 'Switch theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await capture('insights-tables');
  await button(page, 'Switch theme').click();
  await page
    .getByRole('list', { name: 'Table maps' })
    .getByRole('button', { name: /dbo.t_region/ })
    .click();
  await expect(page.getByRole('dialog', { name: 'Table map' })).toBeVisible();
  await capture('table-map');
  await page.getByRole('dialog').getByRole('button', { name: /08:00/ }).click();
  await expect(page.getByRole('dialog', { name: 'Backup map' })).toBeVisible();
  await capture('backup-map');
});
