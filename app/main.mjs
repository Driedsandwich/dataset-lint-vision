import { MIN_DELTA } from './audit.mjs';
import { PRESETS } from './datasets.mjs';
import { SIDE } from './images.mjs';

const element = id => document.getElementById(id);
const create = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const percent = value => (value * 100).toFixed(1).replace(/\.0$/, '') + '%';
const points = value => (value * 100).toFixed(1).replace(/\.0$/, '') + ' pp';
const fraction = ({ correct, total }) => correct + '/' + total;
const views = ['original', 'hidden', 'swapped'];
const presets = new Map(PRESETS.map(preset => [preset.id, preset]));
const runButton = element('run');
const folderButton = element('folder-button');
const select = element('dataset');
const comparison = element('comparison');
const examplePanel = element('example');
const shortcutButton = element('shortcut-example');
const healthyButton = element('healthy-example');
const closeButton = element('close-example');
const cancelButton = element('cancel');
const grid = element('image-grid');

let worker;
let runTrigger;
let exportReport;
let liveDemo = new Map();
let recorded = {};
let recordedLoading = true;
let localResult;
let presetId = 'matched';
let shortcutId = 'matched';
let showingLocal = false;
let exampleTrigger;
let previewRequest = 0;
let pendingPreview;
let displayedPreview;

function setStatus(message, error = false) {
  const panel = element('run-status');
  panel.hidden = false;
  panel.dataset.error = String(error);
  element('status').textContent = message;
  element('audit-announcement').textContent = message;
  element('progress').hidden = !runTrigger;
  cancelButton.hidden = !runTrigger;
}

function syncControls() {
  runButton.disabled = folderButton.disabled = select.disabled = Boolean(runTrigger);
  shortcutButton.disabled = Boolean(runTrigger) || !demoResult(shortcutId);
  healthyButton.disabled = Boolean(runTrigger) || !demoResult('healthy');
}

function finishRun() {
  const lastTrigger = runTrigger;
  runTrigger = undefined;
  syncControls();
  if (document.activeElement === cancelButton) lastTrigger?.focus({ preventScroll: true });
}

function demoResult(id) {
  return liveDemo.get(id) ?? recorded[id];
}

function displayLabel(label) {
  return label === 'SeaLake' ? 'Sea/Lake' : label;
}

function warningText(summary) {
  return summary.warnings.vision ? 'Background shortcut detected' : 'No warning';
}

function renderCards() {
  element('presets').hidden = showingLocal;
  element('shortcut-card').dataset.current = String(presetId === shortcutId);
  element('healthy-card').dataset.current = String(presetId === 'healthy');
  const title = presets.get(shortcutId).title;
  element('shortcut-title').textContent = title;
  shortcutButton.setAttribute('aria-label', 'View example for ' + title);
  for (const [kind, id] of [['shortcut', shortcutId], ['healthy', 'healthy']]) {
    const data = demoResult(id);
    element(kind + '-status').textContent = data
      ? `${warningText(data)} · ${data.warnings.vision}/${data.warnings.total} folds flagged`
      : recordedLoading ? 'Loading recorded scores…' : 'Run the benchmark to see results.';
  }
}

function renderComparison() {
  const data = showingLocal ? localResult : demoResult(presetId);
  const example = data?.example;
  const imageReady = Boolean(example && displayedPreview?.key === example.key &&
    displayedPreview.label === example.label);
  for (const view of views) {
    const score = element(view + '-score');
    const value = data ? percent(data.mean[view]) : '—';
    score.replaceChildren(create('span', 'Balanced accuracy ', 'visually-hidden'), value);
    const prediction = element(view + '-prediction');
    const verdict = element(view + '-verdict');
    prediction.replaceChildren();
    if (imageReady) prediction.append('Prediction ', create('strong', displayLabel(example.predictions[view])));
    else prediction.textContent = data || runTrigger || recordedLoading ? 'Prediction pending' : 'Run the benchmark for a prediction';
    verdict.textContent = imageReady && example.predictions[view] === example.label ? 'Correct' : 'Incorrect';
    verdict.hidden = !exampleTrigger || !imageReady;
  }
  const source = element('score-source');
  if (showingLocal) source.textContent = localResult ? 'Current local audit' : 'Preparing local audit…';
  else if (liveDemo.has(presetId)) source.textContent = 'Current benchmark';
  else if (data) source.textContent = 'Recorded benchmark';
  else source.textContent = recordedLoading ? 'Loading recorded benchmark…' : 'Run benchmark for scores';
  if (exampleTrigger && data) {
    const { vision, total } = data.warnings;
    element('example-title').textContent = warningText(data);
    const threshold = Math.round(MIN_DELTA * 100);
    element('example-description').textContent = vision
      ? `${vision}/${total} folds scored at least ${threshold} points above chance and lost at least ${threshold} points when the background was hidden.`
      : `0/${total} folds met both thresholds for a background shortcut.`;
    element('expected').textContent = example ? `Expected label ${displayLabel(example.label)}` : '';
  }
  renderCards();
}

function clearPreview(busy = true) {
  displayedPreview = undefined;
  grid.setAttribute('aria-busy', String(busy));
  for (const view of views) element(view).hidden = true;
}

function paintPreview(data) {
  for (const [view, rgb] of Object.entries(data.images)) {
    const rgba = new Uint8ClampedArray(SIDE * SIDE * 4).fill(255);
    for (let p = 0; p < SIDE * SIDE; p++) {
      rgba[p * 4] = rgb[p * 3];
      rgba[p * 4 + 1] = rgb[p * 3 + 1];
      rgba[p * 4 + 2] = rgb[p * 3 + 2];
    }
    const canvas = element(view);
    canvas.getContext('2d').putImageData(new ImageData(rgba, SIDE, SIDE), 0, 0);
    canvas.hidden = false;
  }
  displayedPreview = { key: data.key, label: data.label, preset: pendingPreview?.preset };
  pendingPreview = undefined;
  grid.setAttribute('aria-busy', 'false');
}

function setExample(trigger, returnFocus = false) {
  const previous = exampleTrigger;
  exampleTrigger = trigger;
  examplePanel.hidden = !trigger;
  comparison.dataset.open = String(Boolean(trigger));
  for (const button of [shortcutButton, healthyButton]) button.setAttribute('aria-expanded', String(trigger === button));
  if (!trigger && returnFocus) previous?.focus();
}

function requestPreview() {
  const exampleKey = demoResult(presetId)?.example.key;
  const current = pendingPreview ?? displayedPreview;
  if (current?.preset === presetId && (!exampleKey || current.key === exampleKey)) return;
  clearPreview();
  pendingPreview = { preset: presetId, key: exampleKey };
  getWorker().postMessage({ action: 'preview', preset: presetId, exampleKey, request: ++previewRequest });
}

function selectPreset(id, trigger) {
  showingLocal = false;
  presetId = id;
  if (id !== 'healthy') shortcutId = id;
  select.value = id;
  setExample(trigger);
  requestPreview();
  renderComparison();
  if (trigger) closeButton.focus();
}
function metric(label, value) {
  const item = create('dl', undefined, 'metric');
  item.append(create('dt', label), create('dd', value));
  return item;
}

function foldTable(dataset) {
  const details = create('details');
  details.append(create('summary', 'View held-out folds'));
  const table = create('table');
  const header = table.createTHead().insertRow();
  for (const title of ['Fold', 'Original', 'Hidden', 'Swapped', 'CLIP warning', 'Color accuracy', 'Color warning']) {
    const cell = create('th', title);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const fold of dataset.folds) {
    const row = body.insertRow();
    const values = [
      fold.fold + 1, percent(fold.vision.original.balancedAccuracy), percent(fold.vision.hidden.balancedAccuracy),
      percent(fold.vision.swapped.balancedAccuracy), fold.visionWarning ? 'Yes' : 'No',
      percent(fold.color.balancedAccuracy), fold.colorWarning ? 'Yes' : 'No',
    ];
    for (const value of values) row.insertCell().textContent = value;
  }
  const scroll = create('div', undefined, 'fold-table');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Held-out scores for ' + dataset.title);
  scroll.append(table);
  details.append(scroll);
  return details;
}

function showResults(report) {
  const counts = report.comparison;
  const description = counts
    ? 'Correct warnings or clear decisions on the healthy and color-matched folds. CLIP ' +
      fraction(counts.withAI) + ' · color ' + fraction(counts.withoutAI) + '.'
    : 'Each held-out fold uses a classifier fitted on the other folds.';
  element('results-caption').textContent = description;
  const cards = element('result-cards');
  cards.replaceChildren();
  for (const dataset of report.datasets) {
    const card = create('article', undefined, 'result-card');
    const heading = create('div', undefined, 'result-heading');
    heading.append(create('h3', dataset.title), create('span',
      'CLIP warnings ' + dataset.warnings.vision + '/' + dataset.warnings.total,
      dataset.warnings.vision ? 'verdict warn' : 'verdict'));
    const grid = create('div', undefined, 'metric-grid');
    grid.append(
      metric('Original', percent(dataset.mean.original)), metric('Background hidden', percent(dataset.mean.hidden)),
      metric('Background swapped', percent(dataset.mean.swapped)), metric('Drop after hiding', points(dataset.mean.hiddenDrop)),
      metric('Color warnings', dataset.warnings.color + '/' + dataset.warnings.total),
    );
    card.append(heading, grid, foldTable(dataset));
    cards.append(card);
  }
  element('results').hidden = false;
}

function receive({ data }) {
  if (data.type === 'preview' && data.request === previewRequest) {
    paintPreview(data);
    renderComparison();
  }
  if (data.type === 'progress') {
    const progress = element('progress');
    if (data.total) {
      progress.max = data.total;
      progress.value = data.done;
      if (data.done % 12 === 0 || data.done === data.total) setStatus(`${data.text} · ${data.done} / ${data.total} images`);
    } else {
      progress.removeAttribute('value');
      setStatus(data.text);
    }
  }
  if (data.type === 'result') {
    finishRun();
    exportReport = data.result;
    if (showingLocal) {
      [localResult] = exportReport.datasets;
    } else {
      liveDemo = new Map(exportReport.datasets.map(dataset => [dataset.id, dataset]));
      requestPreview();
    }
    renderComparison();
    showResults(exportReport);
    setStatus(`Audit complete · ${exportReport.seconds.toFixed(1)} s. Detailed results are below the comparison.`);
    window.dispatchEvent(new CustomEvent('audit:complete', { detail: exportReport }));
  }
  if (data.type === 'error') {
    if (data.action === 'preview' && data.request !== previewRequest) return;
    if (data.action === 'audit') recoverRun();
    else {
      pendingPreview = undefined;
      clearPreview(false);
    }
    auditError(data.text);
  }
}

function auditError(message) {
  setStatus(message, true);
  window.dispatchEvent(new CustomEvent('audit:error', { detail: message }));
}

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    worker.addEventListener('message', receive);
    worker.addEventListener('error', event => {
      worker.terminate();
      worker = undefined;
      pendingPreview = undefined;
      finishRun();
      if (showingLocal) {
        showingLocal = false;
        select.value = presetId;
      }
      clearPreview(false);
      renderComparison();
      auditError(event.message || 'The browser could not run the audit worker.');
    });
  }
  return worker;
}

function recoverRun() {
  finishRun();
  if (showingLocal) selectPreset(presetId);
}

function start(trigger, files) {
  if (runTrigger) return;
  if (files) {
    showingLocal = true;
    localResult = undefined;
    setExample();
    select.value = 'local';
    pendingPreview = undefined;
    clearPreview();
    ++previewRequest;
  } else if (showingLocal) {
    selectPreset(presetId);
  } else {
    requestPreview();
  }
  runTrigger = trigger;
  syncControls();
  renderComparison();
  element('results').hidden = true;
  element('progress').removeAttribute('value');
  setStatus('Starting the audit…');
  cancelButton.focus();
  getWorker().postMessage({ action: 'audit', files, request: previewRequest });
}

select.addEventListener('change', () => selectPreset(select.value));
shortcutButton.addEventListener('click', () => selectPreset(shortcutId, shortcutButton));
healthyButton.addEventListener('click', () => selectPreset('healthy', healthyButton));
closeButton.addEventListener('click', () => {
  setExample(undefined, true);
  renderComparison();
});
comparison.addEventListener('keydown', event => {
  if (event.key === 'Escape' && exampleTrigger) closeButton.click();
});
runButton.addEventListener('click', () => start(runButton));
folderButton.addEventListener('click', () => element('folder').click());
element('folder').addEventListener('change', ({ target }) => {
  const files = Array.from(target.files);
  target.value = '';
  if (files.length) start(folderButton, files);
});
cancelButton.addEventListener('click', () => {
  worker.terminate();
  worker = undefined;
  pendingPreview = undefined;
  recoverRun();
  requestPreview();
  setStatus('Audit cancelled.');
});
element('export').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportReport, null, 2) + '\n'], { type: 'application/json' }));
  const link = create('a');
  link.href = url;
  link.download = 'dataset-lint-audit.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

clearPreview();
async function initialize() {
  try {
    const response = await fetch(new URL('../data/recorded-benchmark.json', import.meta.url));
    if (!response.ok) throw new Error('Could not load recorded results.');
    recorded = await response.json();
  } catch {
    setStatus('Recorded results could not load. Run benchmark to compute them here.', true);
  } finally {
    recordedLoading = false;
  }
  syncControls();
  if (!showingLocal) requestPreview();
  renderComparison();
}

initialize();
