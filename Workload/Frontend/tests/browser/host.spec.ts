import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import type * as Host from '../hostFixture';

declare global {
  interface Window {
    Harness: typeof Host;
  }
}

let script = '',
  style = '';
test.beforeAll(async () => {
  test.setTimeout(120000);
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
      lib: { entry: resolve('tests/hostFixture.ts'), formats: ['iife'], name: 'Harness' },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  for (const out of Array.isArray(result) ? result : [result]) {
    if (!('output' in out)) continue;
    for (const file of out.output) {
      if (file.type === 'chunk') script = file.code;
      else if (file.fileName.endsWith('.css')) style = String(file.source);
    }
  }
  expect(script.length).toBeGreaterThan(0);
  expect(style.length).toBeGreaterThan(0);
});

for (const host of ['app.fabric.microsoft.com', 'app.powerbi.com']) {
  test(`embedded editor, creation surfaces, screen reader and tab lifecycle on ${host} (isolated host contract)`, async ({
    page,
  }, info) => {
    const origin = `https://${host}`,
      frameOrigin = 'https://workload.example.test';
    // All requests terminate in the fixture, including the two parent origins; a real login is never attempted.
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === '/host-contract')
        return route.fulfill({
          contentType: 'text/html',
          body: `<style>body{margin:0}iframe{width:100%;height:100%;border:0}</style><iframe title="FabricPRA" sandbox="allow-scripts allow-same-origin" src="${frameOrigin}/editor"></iframe>`,
        });
      if (url.origin !== frameOrigin) return route.abort();
      if (url.pathname === '/editor')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html><head><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/test.js"></script></body></html>',
        });
      if (url.pathname === '/test.js')
        return route.fulfill({ contentType: 'application/javascript', body: script });
      if (url.pathname === '/app.css') return route.fulfill({ contentType: 'text/css', body: style });
      if (url.pathname === '/pra.png') return route.fulfill({ path: resolve('public/pra.png') });
      return route.abort();
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const entry of ['create-hub', 'workspace-plus-new']) {
      await page.goto(`${origin}/host-contract`);
      const frame = page.frames().find((f) => f.url() === `${frameOrigin}/editor`)!;
      expect(errors).toEqual([]);
      await frame.evaluate(() => window.Harness.start());
      expect(await frame.evaluate((e) => window.Harness.create(e, true), entry)).toEqual({
        created: 0,
        opened: 0,
      });
      expect(await frame.evaluate((e) => window.Harness.create(e, false), entry)).toEqual({
        created: 1,
        opened: 1,
      });
      const tab = frame.getByRole('tab', { name: 'Configuration', exact: true });
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      const folder = frame.getByRole('textbox', { name: 'Folder path' });
      await folder.fill('saved-folder');
      expect(await frame.evaluate(() => window.Harness.action('canDestroy'))).toMatchObject({
        canDestroy: false,
      });
      await frame.getByRole('button', { name: 'Save', exact: true }).press('Enter');
      await expect(frame.getByText('Plan saved in Fabric.')).toBeVisible();
      expect(await frame.evaluate(() => window.Harness.reopen())).toEqual({ created: 1, opened: 2 });
      await expect(folder).toHaveValue('saved-folder');
      expect(await frame.evaluate(() => window.Harness.action('canDestroy'))).toMatchObject({
        canDestroy: true,
      });
      expect(await frame.evaluate(() => window.Harness.action('canDeactivate'))).toMatchObject({
        canDeactivate: true,
      });
      await frame.evaluate(() => window.Harness.action('onDeactivate'));
      await tab.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(frame.locator('.recovery-charts')).toBeVisible();
      const spoken = await frame.evaluate(() => window.Harness.read());
      expect(spoken).toContain('Recovery objectives');
      expect(spoken).toContain('RPO');
      expect(spoken).toContain('RTO');
      for (const theme of ['light', 'dark']) {
        await frame.evaluate((name) => window.Harness.theme(name), theme);
        await expect(frame.locator('html')).toHaveAttribute('data-theme', theme);
        if (entry === 'create-hub') {
          const path = info.outputPath(`host-${host}-${theme}.png`);
          await page.screenshot({ path });
          await info.attach(`${host}-${theme}`, { path, contentType: 'image/png' });
        }
        for (const width of [1280, 640, 320]) {
          await page.setViewportSize({ width, height: Math.round(width * 0.75) });
          const open = frame.getByRole('button', { name: 'Recovery objectives', exact: true });
          await open.press('Enter');
          await expect(frame.getByRole('dialog')).toBeVisible();
          expect(
            await frame.locator('.sheet').evaluate((e) => e.scrollWidth - e.clientWidth)
          ).toBeLessThanOrEqual(2);
          await page.keyboard.press('Escape');
          await expect(open).toBeFocused();
        }
        await page.setViewportSize({ width: 1280, height: 960 });
      }
      await frame.getByRole('tab', { name: 'Help' }).press('Enter');
      await frame.getByRole('button', { name: 'Open documentation' }).press('Enter');
      await expect(frame.getByRole('heading', { name: 'Your first backup' })).toBeVisible();
      await page.keyboard.press('Escape');
      expect(await frame.evaluate(() => window.Harness.failure())).toEqual({
        created: 1,
        opened: 2,
        failures: 1,
      });
      expect(await frame.evaluate(() => window.Harness.openIncident())).toEqual({ created: 1, opened: 3 });
      await expect(frame.getByRole('dialog', { name: 'Recovery objectives' })).toBeVisible();
      await expect(frame.getByRole('tab', { name: 'Executions' })).toHaveAttribute('aria-selected', 'true');
      await frame.evaluate(
        (creation) => window.Harness.action(creation ? 'onDestroy' : 'onDelete'),
        entry === 'create-hub'
      );
      await expect(frame.getByRole('main')).toHaveCount(0);
      expect(errors).toEqual([]);
    }
  });
}
