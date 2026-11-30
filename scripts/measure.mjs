import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { serve } from './serve.mjs';

const { chromium } = process.env.PLAYWRIGHT_MODULE
  ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href)
  : await import('playwright');

const server = serve();
const served = new Map();
server.prependListener('request', (request, response) => {
  response.on('finish', () => {
    const key = new URL(request.url, 'http://localhost').pathname;
    const info = served.get(key) ?? { count: 0, bytes: 0, status: {} };
    info.count++;
    if (request.method === 'GET') info.bytes += Number(response.getHeader('content-length') ?? 0);
    info.status[response.statusCode] = (info.status[response.statusCode] ?? 0) + 1;
    served.set(key, info);
  });
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const controls = { rounds: [], errors: [], external: [] };
const output = new URL('../evidence/browser-runs.json', import.meta.url);
let browser;

try {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  });
  const context = await browser.newContext({ viewport: { width: 1350, height: 980 } });
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    controls.external.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.on('console', message => {
    if (['warning', 'error'].includes(message.type()) && controls.errors.length < 30) {
      controls.errors.push({ type: message.type(), text: message.text() });
    }
  });
  page.on('pageerror', error => controls.errors.push({ type: 'pageerror', text: error.message }));
  await page.addInitScript(() => {
    window.measured = [];
    window.measureError = '';
    window.addEventListener('audit:complete', event => window.measured.push(event.detail));
    window.addEventListener('audit:error', event => { window.measureError = event.detail; });
  });

  controls.browser = browser.version();
  controls.node = process.version;
  await page.goto(origin);
  await page.locator('#image-grid[aria-busy="false"] canvas#original').waitFor({ state: 'visible' });
  controls.hardwareConcurrency = await page.evaluate(() => navigator.hardwareConcurrency);
  console.log('Chromium ' + controls.browser + ', browser reports ' + controls.hardwareConcurrency + ' logical CPUs');
  for (let round = 0; round < 2; round++) {
    await page.getByRole('button', { name: 'Run benchmark' }).click();
    await page.waitForFunction(index => window.measured.length > index || window.measureError, round, { timeout: 750_000 });
    const error = await page.evaluate(() => window.measureError);
    if (error) throw new Error(error);
    const report = await page.evaluate(index => window.measured[index], round);
    controls.rounds.push(report);
    const compact = report.datasets.map(({ id, warnings, mean }) => ({ id, warnings, mean }));
    console.log(JSON.stringify({
      run: round + 1, seconds: report.seconds, modelSeconds: report.modelSeconds, wasWarm: report.wasWarm,
      embeddings: report.embeddings, crossOriginIsolated: report.crossOriginIsolated, matchedControl: report.matchedControl,
      comparison: report.comparison, datasets: compact,
    }, null, 2));
    assert.equal(report.wasWarm, round > 0);
    assert.equal(report.datasets.length, 3);
    assert.equal(report.matchedControl.maxRgbMeanDelta, 0);
    assert.equal(report.matchedControl.maxHistogramBinDelta, 0);
    await writeFile(output, JSON.stringify(controls, null, 2) + '\n');
  }
  assert.deepEqual(controls.rounds[0].datasets, controls.rounds[1].datasets);
  assert.equal(controls.external.length, 0);
  for (const [path, data] of served) {
    if (path.endsWith('.onnx')) controls.modelRequest = { path, ...data };
  }
  console.log('Model response ' + JSON.stringify(controls.modelRequest));
  assert.equal(controls.modelRequest?.count, 1);
  assert.equal(controls.modelRequest?.status[200], 1);

  await page.locator('#results').scrollIntoViewIfNeeded();
  await page.screenshot({ path: new URL('../evidence/browser-result.png', import.meta.url).pathname, fullPage: true });
} catch (error) {
  controls.failure = error.stack;
  throw error;
} finally {
  controls.servedResponses = Array.from(served.values()).reduce((total, info) => total + info.count, 0);
  await writeFile(output, JSON.stringify(controls, null, 2) + '\n');
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
