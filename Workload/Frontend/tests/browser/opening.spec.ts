import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import type { Gateway, Plan } from '../../src/types';

async function holdScripts(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((ready) => {
    release = ready;
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') await gate;
    await route.continue();
  });
  return release;
}

test('shows the product before JavaScript starts and keeps lazy tab loading local', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 640 });
  const start = await holdScripts(page);
  try {
    await page.goto('/demo', { waitUntil: 'commit' });
    await expect(page.getByRole('heading', { name: 'FabricPRA' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Opening FabricPRA...');
    const shell = page.locator('.opening');
    await expect
      .poll(() => shell.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    expect(await shell.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
    expect(await shell.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(320);
  } finally {
    start();
  }
  const executions = page.getByRole('tab', { name: 'Executions', exact: true });
  await expect(executions).toBeVisible();
  const loadTab = await holdScripts(page);
  try {
    await executions.click();
    await expect(page.getByRole('status').filter({ hasText: 'Loading...' })).toBeVisible();
    await expect(page.locator('.opening')).toHaveCount(0);
  } finally {
    loadTab();
  }
  await expect(page.getByRole('tabpanel', { name: 'Executions' })).toBeVisible();
});

test('About gives the banner and individually described GitHub links room on desktop', async ({ page }) => {
  await page.goto('/demo');
  await page.getByRole('button', { name: 'About', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'About FabricPRA' });
  await expect(dialog.getByRole('heading', { name: 'Backup for PRA Zone Manager' })).toBeVisible();
  expect(await dialog.evaluate((el: HTMLElement) => el.offsetWidth)).toBeGreaterThanOrEqual(840);
  expect(await dialog.getByRole('img').evaluate((el) => el.clientWidth)).toBeGreaterThan(750);
  const links = dialog.getByRole('navigation', { name: 'GitHub resources' });
  for (const name of ['GitHub repository', 'Releases', 'Issues']) {
    await expect(links.getByRole('link', { name, exact: true })).toHaveAccessibleDescription(/\S/);
  }
});

declare global {
  interface Window {
    OpeningFixture: typeof import('../../src/App');
    closeEditor: () => void;
    connectWorkspace: () => void;
    failPlanRead: () => void;
  }
}

test('reports the actual connection and plan read, including failure, retry and close', async ({ page }) => {
  test.setTimeout(120000);
  // Exercise the same entry point as Fabric, with both promises controlled by the test.
  const { build } = await import('vite');
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      minify: false,
      lib: { entry: resolve('src', 'App.tsx'), formats: ['iife'], name: 'OpeningFixture' },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  await page.route('**/opening-fixture', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' })
  );
  await page.goto('/opening-fixture');
  for (const out of Array.isArray(result) ? result : [result]) {
    if (!('output' in out)) continue;
    for (const file of out.output) {
      if (file.type === 'chunk') await page.addScriptTag({ content: file.code });
      else if (file.fileName.endsWith('.css')) await page.addStyleTag({ content: String(file.source) });
    }
  }
  await page.evaluate(() => {
    const gateway = {
      load: () =>
        new Promise<Plan>((_, reject) => {
          window.failPlanRead = () => reject(new Error('Sample read failed.'));
        }),
    } as Gateway;
    const connect = () =>
      new Promise<Gateway>((resolve) => {
        window.connectWorkspace = () => resolve(gateway);
      });
    window.closeEditor = window.OpeningFixture.renderEditor(document.getElementById('root')!, connect).close;
  });
  const status = page.getByRole('status');
  await expect(status).toHaveText('Opening the workspace...');
  await page.waitForFunction(() => typeof window.connectWorkspace === 'function');
  await page.evaluate(() => window.connectWorkspace());
  await expect(status).toHaveText('Reading the backup plan...');
  if (process.env.PRA_CAPTURE) {
    await page.locator('.opening-art img').evaluate((image: HTMLImageElement) => image.decode());
    await page.screenshot({
      path: resolve('..', '..', 'docs', 'images', 'opening.png'),
      animations: 'disabled',
    });
  }
  await page.evaluate(() => window.failPlanRead());
  await expect(page.getByRole('alert')).toContainText('Sample read failed.');
  await expect(status).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry' }).press('Enter');
  await expect(status).toHaveText('Opening the workspace...');
  await page.evaluate(() => window.closeEditor());
  await expect(page.locator('#root')).toBeEmpty();
});
