import { audit, compareWarnings } from './audit.mjs';
import { createEncoder } from './clip.mjs';
import { demoData, localData } from './datasets.mjs';

let encoder;
let busy = false;
let previews;

self.addEventListener('message', async ({ data }) => {
  const { action, preset, files, request, exampleKey } = data;
  if (action === 'audit' && busy) return;
  try {
    if (action === 'preview') {
      previews ??= demoData();
      const datasets = await previews;
      const selected = datasets.find(dataset => dataset.id === preset);
      const item = exampleKey ? selected.items.find(row => row.key === exampleKey) : selected.items[0];
      if (!item) throw new Error('The selected example could not be found.');
      const { original, hidden, swapped } = await item.views();
      self.postMessage({
        type: 'preview', request, images: { original, hidden, swapped },
        key: item.key, label: item.label,
      }, [original.buffer, hidden.buffer, swapped.buffer]);
      return;
    }
    if (action !== 'audit') return;
    busy = true;
    const start = performance.now();
    const wasWarm = Boolean(encoder);
    self.postMessage({ type: 'progress', text: 'Preparing images and masks…' });
    const datasets = files ? [await localData(files)] : await demoData();
    const modelStart = performance.now();
    if (!encoder) {
      self.postMessage({ type: 'progress', text: 'Loading the 89.1 MB CLIP vision model…' });
      encoder = await createEncoder();
    }
    const modelSeconds = (performance.now() - modelStart) / 1000;
    const result = await audit(datasets, encoder, (done, total, title) =>
      self.postMessage({ type: 'progress', text: title, done, total }), { includeExample: true });
    if (!files) result.comparison = compareWarnings(result);
    if (files) {
      const { original, hidden, swapped } = await datasets[0].items[0].views();
      self.postMessage({ type: 'preview', request, images: { original, hidden, swapped },
        key: datasets[0].items[0].key, label: datasets[0].items[0].label,
      }, [original.buffer, hidden.buffer, swapped.buffer]);
    }
    self.postMessage({ type: 'result', result: {
      ...result, wasWarm, modelSeconds, seconds: (performance.now() - start) / 1000,
      crossOriginIsolated: self.crossOriginIsolated,
    } });
  } catch (error) {
    if (action === 'preview') previews = undefined;
    self.postMessage({ type: 'error', action, request, text: error.message || String(error) });
  } finally {
    if (action === 'audit') busy = false;
  }
});
