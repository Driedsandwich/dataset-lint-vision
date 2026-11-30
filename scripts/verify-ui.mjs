import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axe from 'axe-core';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const basePath = '/dataset-lint-vision/';
const screens = new URL('../screens/', import.meta.url);
const upstream = JSON.parse(await readFile(new URL('../evidence/core/browser-runs.json', import.meta.url))).rounds[0];
const recorded = JSON.parse(await readFile(new URL('../data/recorded-benchmark.json', import.meta.url)));
const uiOnly = process.argv.includes('--ui-only');
const localOnly = process.argv.includes('--local-only');
const reportFile = uiOnly ? 'ui-smoke' : localOnly ? 'ui-local' : 'ui-verification';
const evidence = new URL(`../evidence/${reportFile}.json`, import.meta.url);
const verified = { headless: true, pagesPath: basePath, isolationHeaders: false, viewports: {}, blocked: [], networkErrors: [], pageErrors: [] };
const allowedReads = new Map();
const server = serve({ isolated: false, basePath }).listen(0, '127.0.0.1');
verified.modelResponses = [];
server.prependListener('request', (request, response) => {
  if (!request.url.endsWith('.onnx')) return;
  response.on('finish', () => verified.modelResponses.push({ path: request.url, status: response.statusCode, bytes: Number(response.getHeader('content-length')) }));
});
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;

async function tabTo(page, selector) {
  const target = page.locator(selector);
  for (let step = 0; step < 25; step++) {
    await page.keyboard.press('Tab');
    if (!await target.evaluate(node => node === document.activeElement)) continue;
    const outline = await target.evaluate(node => {
      const css = getComputedStyle(node);
      return { width: parseFloat(css.outlineWidth), offset: parseFloat(css.outlineOffset), style: css.outlineStyle };
    });
    assert.ok(outline.width >= 3 && outline.offset >= 3 && outline.style === 'solid', JSON.stringify(outline));
    return;
  }
  throw new Error(`Tab did not reach ${selector}`);
}

async function checkFocus(page, id) {
  assert.equal(await page.evaluate(() => document.activeElement.id), id);
  assert.ok(await page.locator('#' + id).evaluate(node => node.matches(':focus-visible')));
}

async function checkAxe(page) {
  await page.evaluate(axe.source);
  const result = await page.evaluate(() => window.axe.run({
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
  }));
  assert.deepEqual(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })), []);
  assert.ok(result.passes.some(rule => rule.id === 'color-contrast'));
  return { violations: result.violations.length, manualReview: result.incomplete.map(rule => rule.id) };
}

async function checkPalette(page) {
  const colors = await page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    return Object.fromEntries(['ink', 'muted', 'paper', 'surface', 'surface-hover', 'banner', 'focus', 'control-line', 'line'].map(key =>
      [key, css.getPropertyValue('--' + key).trim()]));
  });
  function luminance(hex) {
    const channels = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255).map(channel =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  function measure(pairs, threshold) {
    const checks = pairs.map(([foreground, background]) => {
      const [light, dark] = [luminance(colors[foreground]), luminance(colors[background])].sort((a, b) => b - a);
      return { foreground, background, ratio: (light + 0.05) / (dark + 0.05) };
    });
    const minimum = Math.min(...checks.map(check => check.ratio));
    assert.ok(minimum >= threshold, JSON.stringify(checks));
    return { minimum, threshold, checks };
  }
  const text = measure([
    ['ink', 'paper'], ['muted', 'paper'], ['ink', 'surface'], ['muted', 'surface'],
    ['ink', 'surface-hover'], ['ink', 'banner'], ['muted', 'banner'],
    ['paper', 'ink'], ['paper', 'muted'],
  ], 4.5);
  const controls = measure([
    ['control-line', 'paper'], ['control-line', 'banner'], ['control-line', 'surface'],
    ['control-line', 'surface-hover'],
    ['focus', 'paper'], ['focus', 'banner'], ['focus', 'surface'],
  ], 3);
  return { colors, text, controls };
}

async function initialize(page) {
  page.on('pageerror', error => verified.pageErrors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) verified.networkErrors.push([response.url(), response.status()]);
  });
  await page.addInitScript(() => {
    window.uiAudit = { report: null, error: null };
    window.addEventListener('audit:complete', event => { window.uiAudit.report = event.detail; });
    window.addEventListener('audit:error', event => { window.uiAudit.error = event.detail; });
  });
  await page.goto(origin + basePath);
  await page.locator('#original-prediction strong').getByText('Residential', { exact: true }).waitFor();
}

async function scoreRow(page) {
  return (await page.locator('.score').allTextContents()).map(text => text.replace('Balanced accuracy ', ''));
}

async function checkComparison(page, label, viewport) {
  await initialize(page);
  assert.deepEqual(await scoreRow(page), ['95%', '50%', '5%']);
  assert.equal(await page.locator('#score-source').textContent(), 'Recorded benchmark');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  const result = { ...viewport, initial: await checkAxe(page) };
  await page.screenshot({ path: new URL(`${label}-initial.png`, screens).pathname });

  await tabTo(page, '#shortcut-example');
  await page.keyboard.press('Enter');
  await checkFocus(page, 'close-example');
  await page.locator('#example-title').getByText('Background shortcut detected', { exact: true }).waitFor();
  assert.equal(await page.locator('#expected').textContent(), 'Expected label Residential');
  assert.deepEqual(await page.locator('.prediction .verdict').allTextContents(), ['Correct', 'Incorrect', 'Incorrect']);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  result.example = await checkAxe(page);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: new URL(`${label}-example.png`, screens).pathname });
  await page.keyboard.press('Escape');
  await checkFocus(page, 'shortcut-example');
  assert.ok(await page.locator('#example').isHidden());

  await tabTo(page, '#dataset');
  await page.keyboard.press('ArrowDown');
  await page.locator('#original-prediction strong').getByText('Cat', { exact: true }).waitFor();
  assert.deepEqual(await scoreRow(page), ['97.5%', '100%', '97.5%']);
  await page.keyboard.press('ArrowDown');
  await page.locator('#original-prediction strong').getByText('Residential', { exact: true }).waitFor();
  assert.deepEqual(await scoreRow(page), ['98.3%', '50%', '1.7%']);
  await tabTo(page, '#healthy-example');
  await page.keyboard.press('Space');
  await checkFocus(page, 'close-example');
  assert.equal(await page.locator('#example-title').textContent(), 'No warning');
  await page.keyboard.press('Enter');
  await checkFocus(page, 'healthy-example');
  assert.ok(await page.locator('#example').isHidden());
  await tabTo(page, '#local-format > summary');
  const format = page.locator('#local-format');
  await page.keyboard.press('Space');
  assert.equal(await format.evaluate(node => node.open), true);
  await page.keyboard.press('Enter');
  assert.equal(await format.evaluate(node => node.open), false);
  result.keyboard = ['tab and visible focus', 'select all sample datasets', 'open both examples', 'close with Escape and Enter', 'restore focus', 'toggle local folder instructions'];
  return result;
}

async function waitForAudit(page) {
  await page.waitForFunction(() => window.uiAudit.report || window.uiAudit.error, null, { timeout: 360_000 });
  const { error, report } = await page.evaluate(() => window.uiAudit);
  assert.equal(error, null);
  return report;
}

async function checkExport(page, report) {
  assert.equal(await page.locator('#results').isVisible(), true);
  await tabTo(page, '#export');
  const downloaded = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const file = await downloaded;
  assert.equal(file.suggestedFilename(), 'dataset-lint-audit.json');
  assert.deepEqual(JSON.parse(await readFile(await file.path())), report);
}

async function checkRun(page) {
  await tabTo(page, '#run');
  await page.keyboard.press('Enter');
  await checkFocus(page, 'cancel');
  await page.keyboard.press('Enter');
  await checkFocus(page, 'run');
  assert.equal(await page.locator('#status').textContent(), 'Audit cancelled.');
  await page.keyboard.press('Enter');
  await checkFocus(page, 'cancel');
  const report = await waitForAudit(page);
  await checkFocus(page, 'run');
  assert.equal(report.crossOriginIsolated, false);
  assert.equal(await page.locator('#score-source').textContent(), 'Current benchmark');
  assert.deepEqual(report.datasets.map(({ example, ...data }) => data), upstream.datasets);
  assert.deepEqual(report.matchedControl, upstream.matchedControl);
  assert.deepEqual(report.comparison, upstream.comparison);
  for (const { id, mean, warnings, example } of report.datasets) assert.deepEqual({ mean, warnings, example }, recorded[id]);
  await checkExport(page, report);
  const firstFoldSummary = page.locator('#result-cards summary').first();
  await page.keyboard.press('Tab');
  assert.equal(await firstFoldSummary.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Enter');
  assert.equal(await firstFoldSummary.evaluate(node => node.parentElement.open), true);
  const resultsAxe = await checkAxe(page);
  return { seconds: report.seconds, modelSeconds: report.modelSeconds, images: report.datasets.map(dataset => dataset.images), unchanged: true, keyboard: ['start', 'cancel', 'restart', 'export JSON', 'show held-out folds'], ...resultsAxe };
}

async function localFixture(page, directory) {
  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, 24, 24);
    ctx.fillStyle = 'white';
    ctx.fillRect(8, 8, 8, 8);
    const mask = canvas.toDataURL('image/png').split(',')[1];
    return [mask, ...['#96463f', '#2da876', '#a0852a', '#3165a3'].map((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 24, 24);
      ctx.fillStyle = i % 2 ? '#333333' : '#dddddd';
      ctx.fillRect(8, 8, 8, 8);
      return canvas.toDataURL('image/png').split(',')[1];
    })];
  });
  const [mask, ...photos] = images;
  const items = photos.map((image, index) => ({ image: `photo-${index}.png`, mask: 'mask.png', label: index % 2 ? 'Dark' : 'Light', fold: Math.floor(index / 2) }));
  await Promise.all(items.map(({ image }, i) => writeFile(join(directory, image), Buffer.from(photos[i], 'base64'))));
  await writeFile(join(directory, 'mask.png'), Buffer.from(mask, 'base64'));
  await writeFile(join(directory, 'manifest.json'), JSON.stringify({ name: 'Browser verification fixture', items }));
}

async function checkLocal(page) {
  const directory = await mkdtemp(join(tmpdir(), 'dataset-lint-ui-'));
  try {
    // Register file chooser interception before navigating on routed Chromium contexts.
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      (async () => {
        await initialize(page);
        await localFixture(page, directory);
        await tabTo(page, '#folder-button');
        await page.keyboard.press('Enter');
      })(),
    ]);
    await chooser.setFiles(directory);
    const report = await waitForAudit(page);
    await checkFocus(page, 'folder-button');
    assert.equal(report.datasets[0].id, 'local');
    assert.equal(report.datasets[0].images, 4);
    assert.equal(report.datasets[0].folds.length, 2);
    assert.equal(await page.locator('#score-source').textContent(), 'Current local audit');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await checkExport(page, report);
    return { images: report.datasets[0].images, folds: report.datasets[0].folds.length, seconds: report.seconds, keyboardOpenedChooser: true, exportMatches: true };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

try {
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  verified.chromium = browser.version();
  for (const [label, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
    const viewport = { width, height };
    const mobile = label === 'mobile';
    if (localOnly && !mobile) continue;
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.origin === origin && url.pathname.startsWith(basePath) && ['GET', 'HEAD'].includes(method)) {
        allowedReads.set(url.pathname, (allowedReads.get(url.pathname) ?? 0) + 1);
        return route.continue();
      }
      verified.blocked.push({ url: url.href, method });
      return route.abort();
    });
    const page = await context.newPage();
    verified.viewports[label] = await checkComparison(page, label, viewport);
    verified.contrast ??= await checkPalette(page);
    if (!uiOnly && !localOnly) verified.viewports[label].benchmark = await checkRun(page);
    if (!uiOnly && mobile) {
      const localPage = await context.newPage();
      verified.local = await checkLocal(localPage);
    }
    await context.close();
    console.log(`${label} ${width}×${height} passed`);
  }
  if (!uiOnly) {
    assert.ok(verified.modelResponses.length >= (localOnly ? 1 : 3));
    assert.ok(verified.modelResponses.every(model => model.status === 200 && model.bytes === 89117001));
    assert.ok([...allowedReads.keys()].some(path => path.endsWith('.wasm')));
  }
  assert.deepEqual(verified.blocked, []);
  assert.deepEqual(verified.networkErrors, []);
  assert.deepEqual(verified.pageErrors, []);
  console.log(`Lowest measured text contrast ${verified.contrast.text.minimum.toFixed(2)}:1`);
  console.log(`Lowest measured control-border or focus contrast ${verified.contrast.controls.minimum.toFixed(2)}:1`);
} catch (error) {
  verified.failure = error.stack;
  throw error;
} finally {
  verified.allowedReads = {
    count: [...allowedReads.values()].reduce((sum, count) => sum + count, 0),
    uniquePaths: allowedReads.size,
  };
  await writeFile(evidence, JSON.stringify(verified, null, 2) + '\n');
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
