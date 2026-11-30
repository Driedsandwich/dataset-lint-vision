import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const basePath = '/dataset-lint-vision/';
const server = serve({ isolated: false, basePath }).listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}${basePath}data/ATTRIBUTION.txt`);
  const result = await page.evaluate(() => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../app/worker.mjs', location.href), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'result') resolve(data.result);
      if (data.type === 'error') reject(new Error(data.text));
    };
    worker.onerror = event => reject(new Error(event.message));
    worker.postMessage({ action: 'audit' });
  }));
  const corePath = new URL('../evidence/core/browser-runs.json', import.meta.url);
  const core = JSON.parse(await readFile(corePath, 'utf8')).rounds[0];
  assert.deepEqual(result.datasets.map(({ example, ...dataset }) => dataset), core.datasets);
  assert.deepEqual(result.comparison, core.comparison);
  assert.deepEqual(result.matchedControl, core.matchedControl);
  const data = Object.fromEntries(result.datasets.map(({ id, mean, warnings, example }) => [id, { mean, warnings, example }]));
  await writeFile(new URL('../data/recorded-benchmark.json', import.meta.url), JSON.stringify(data, null, 2) + '\n');
  console.log(JSON.stringify({ browser: browser.version(), seconds: result.seconds, recorded: data }, null, 2));
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
