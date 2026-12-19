import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';

const errors = new WeakMap<Page, string[]>();
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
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

test('selection, validation, deployment and a single explicit execution', async ({ page }) => {
  await open(page);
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
  await expect(page.getByText('13 results')).toBeVisible();
  await expect(page.getByText(/Run requested/)).toHaveCount(0, { timeout: 13000 });
  await expect(page.locator('.jobs tbody tr')).toHaveCount(13);
});

test('can deploy while monitoring without losing the schedule or a newer draft', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-06-17T10:00:00Z') });
  await open(page);
  await page.clock.pauseAt(new Date('2026-06-17T10:01:00Z'));
  await button(page, 'Execute').click();
  await button(page, 'Run backup').click();
  await expect(page.getByText(/Run requested/)).toBeVisible();
  await tab(page, 'Configuration');
  await page.getByRole('checkbox', { name: 't_customer' }).check();
  await expect(button(page, 'Execute')).toBeDisabled();
  await button(page, 'Deploy').click();
  await button(page, 'Skip').click();
  await page.getByRole('textbox', { name: 'Folder path' }).fill('next-draft');
  await page.clock.fastForward(5500);
  await expect(page.getByText(/Run requested/)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Folder path' })).toHaveValue('next-draft');
  await expect(button(page, 'Execute')).toBeEnabled();
  await tab(page, 'Notebooks');
  await expect(page.locator('.books>li')).toHaveCount(5);
  await tab(page, 'Schedules');
  await expect(page.getByRole('switch', { name: 'Enable Morning recovery point' })).toBeChecked();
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
  await expect(page.getByRole('checkbox', { name: 't_region' })).toBeDisabled();
  await expect(button(page, 'Deploy')).toBeDisabled();
  await button(page, 'Switch theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await button(page, 'Switch to French').click();
  await expect(page.getByText('Explorateur OneLake')).toBeVisible();
  await tab(page, 'Planifications');
  await expect(button(page, 'Nouvel horaire')).toHaveCount(0);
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
  await expect(drawer).toContainText('120 min');
  const target = drawer.getByRole('spinbutton', { name: 'RPO (min)' });
  await target.fill('85');
  await page.clock.setFixedTime(new Date('2026-06-17T10:05:00Z'));
  await drawer.getByRole('button', { name: 'Refresh RPO/RTO' }).click({ timeout: 4500 });
  await expect(drawer).toContainText('125 min');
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
  await expect(page.getByText('13 results')).toBeVisible();
  await expect(page.getByText(/Run requested/)).toHaveCount(0, { timeout: 13000 });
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
      for (const name of ['Configuration', 'Executions', 'Schedules', 'Notebooks']) {
        await tab(page, name);
        await expect(page.getByRole('tabpanel', { name })).toBeVisible();
        await expect(page.getByRole('tabpanel', { name })).toContainText(
          name === 'Configuration'
            ? 'Selected sources'
            : name === 'Executions'
              ? 'Verified copies'
              : name === 'Schedules'
                ? 'Morning recovery point'
                : 'Run history'
        );
        const overflow = await page.evaluate(() =>
          Array.from(
            document.querySelectorAll(
              'body,main,.content,.pane,.tree-search,.fields,.fields>.fui-Field,.builder-body,.nav,.ribbon,.toolbar,.point,.master,.week,.book-detail'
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
  const capture = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: resolve('..', '..', 'docs', 'images', name + '.png'),
      animations: 'disabled',
    });
  };
  await open(page);
  await expect(page.locator('.code-view')).toBeVisible();
  await capture('configuration');
  await tab(page, 'Executions');
  await expect(button(page, 'Review copy')).toBeVisible();
  await capture('executions');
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
  await tab(page, 'Schedules');
  await expect(page.locator('.calendar .event').first()).toBeVisible();
  await capture('schedules');
  await tab(page, 'Notebooks');
  await expect(page.getByText('Run history')).toBeVisible();
  await capture('notebooks');
});
