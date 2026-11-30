import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from './serve.mjs';

const fixture = resolve(process.argv[2] || '');
const manifest = JSON.parse(await readFile(join(fixture, 'manifest.json'), 'utf8'));
const { chromium } = process.env.PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href)
  : await import('playwright');
const server = serve({ isolated: false });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;

try {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const external = [];
  const networkWrites = [];
  await context.route('**/*', route => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin) {
      external.push(request.url());
      return route.abort();
    }
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      networkWrites.push(request.method());
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.addEventListener('audit:complete', event => { window.localReport = event.detail; });
    window.addEventListener('audit:error', event => { window.localError = event.detail; });
  });
  await page.goto(origin);
  await page.getByRole('combobox', { name: 'Sample dataset' }).selectOption('healthy');
  await page.locator('#original-prediction strong').getByText('Cat', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);

  await page.locator('#folder').setInputFiles(fixture);
  await page.waitForFunction(() => window.localReport || window.localError, null, { timeout: 120_000 });
  const error = await page.evaluate(() => window.localError);
  assert.equal(error, undefined);
  const result = await page.evaluate(() => window.localReport);
  assert.equal(result.datasets[0].id, 'local');
  assert.equal(result.datasets[0].images, manifest.items.length);
  assert.equal(result.datasets[0].folds.length, new Set(manifest.items.map(item => item.fold)).size);
  assert.equal(result.crossOriginIsolated, false);
  await page.locator('#image-grid[aria-busy="false"] canvas#original').waitFor({ state: 'visible' });

  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  const download = await downloadEvent;
  assert.deepEqual(JSON.parse(await readFile(await download.path(), 'utf8')), result);
  assert.deepEqual(external, []);
  assert.deepEqual(networkWrites, []);
  console.log(JSON.stringify({
    browser: browser.version(),
    isolated: result.crossOriginIsolated,
    viewport: 390,
    horizontalOverflow: false,
    images: result.datasets[0].images,
    folds: result.datasets[0].folds.length,
    embeddings: result.embeddings,
    seconds: result.seconds,
    exportMatchesBrowser: true,
    outsideOriginRequests: external.length,
    networkWrites: networkWrites.length,
  }, null, 2));
} finally {
  if (browser) await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
