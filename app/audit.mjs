import { SIDE, backgroundColors } from './images.mjs';

export const MIN_DELTA = 0.20;
const VIEWS = ['original', 'hidden', 'swapped'];

function centroidClassifier(training, labels, vectorFor) {
  const centers = labels.map(label => {
    const vectors = training.filter(row => row.label === label).map(vectorFor);
    const center = new Float64Array(vectors[0].length);
    for (const vector of vectors) {
      for (let i = 0; i < center.length; i++) center[i] += vector[i] / vectors.length;
    }
    return { label, center };
  });
  return vector => {
    let best = Infinity;
    let prediction;
    for (const { label, center } of centers) {
      let distance = 0;
      for (let i = 0; i < center.length; i++) distance += (vector[i] - center[i]) ** 2;
      if (distance < best) {
        best = distance;
        prediction = label;
      }
    }
    return prediction;
  };
}

function score(test, labels, predict, vectorFor) {
  const counts = Object.fromEntries(labels.map(label => [label, { correct: 0, total: 0 }]));
  for (const row of test) {
    const cell = counts[row.label];
    cell.total++;
    if (predict(vectorFor(row)) === row.label) cell.correct++;
  }
  const outcomes = Object.values(counts);
  return {
    balancedAccuracy: outcomes.reduce((sum, cell) => sum + cell.correct / cell.total, 0) / labels.length,
    correct: outcomes.reduce((sum, cell) => sum + cell.correct, 0),
    total: test.length,
    perLabel: counts,
  };
}

function foldsOf(dataset) {
  const folds = [...new Set(dataset.items.map(item => item.fold))].sort((a, b) => a - b);
  const labels = [...new Set(dataset.items.map(item => item.label))].sort();
  if (folds.length < 2 || labels.length < 2) throw new Error('Use at least two folds and two labels.');
  for (const fold of folds) {
    const present = new Set(dataset.items.filter(item => item.fold === fold).map(item => item.label));
    if (present.size !== labels.length) throw new Error('Every fold must include all labels. Check fold ' + fold + '.');
  }
  return { folds, labels };
}

function evaluate(rows, dataset, { folds, labels }, includeExample) {
  const chance = 1 / labels.length;
  const reaches = delta => delta >= MIN_DELTA - 1e-12;
  const examples = new Map();
  const runs = folds.map(fold => {
    const train = rows.filter(row => row.fold !== fold);
    const test = rows.filter(row => row.fold === fold);
    const predictVision = centroidClassifier(train, labels, row => row.clip.original);
    const predictColors = centroidClassifier(train, labels, row => row.colors.vector);
    const vision = Object.fromEntries(VIEWS.map(view => [
      view, score(test, labels, predictVision, row => row.clip[view]),
    ]));
    if (includeExample) {
      for (const row of test) {
        if (!dataset.expectedWarning && row !== rows[0]) continue;
        const predictions = Object.fromEntries(VIEWS.map(view => [view, predictVision(row.clip[view])]));
        examples.set(row.key, { key: row.key, label: row.label, fold, predictions });
      }
    }
    const color = score(test, labels, predictColors, row => row.colors.vector);
    const hiddenDrop = vision.original.balancedAccuracy - vision.hidden.balancedAccuracy;
    const swapDrop = vision.original.balancedAccuracy - vision.swapped.balancedAccuracy;
    return {
      fold, train: train.length, test: test.length, vision, color, hiddenDrop, swapDrop,
      visionWarning: reaches(vision.original.balancedAccuracy - chance) && reaches(hiddenDrop),
      colorWarning: reaches(color.balancedAccuracy - chance),
    };
  });

  const example = rows.map(row => examples.get(row.key)).find(item => item &&
    item.predictions.original === item.label && item.predictions.hidden !== item.label &&
    item.predictions.swapped !== item.label) ?? examples.get(rows[0].key);
  const average = get => runs.reduce((sum, fold) => sum + get(fold), 0) / runs.length;
  return {
    id: dataset.id, title: dataset.title, chance,
    ...(typeof dataset.expectedWarning === 'boolean' && { expectedWarning: dataset.expectedWarning }),
    images: rows.length, folds: runs,
    ...(example && { example }),
    mean: {
      ...Object.fromEntries(VIEWS.map(view => [view, average(fold => fold.vision[view].balancedAccuracy)])),
      hiddenDrop: average(fold => fold.hiddenDrop),
      swapDrop: average(fold => fold.swapDrop),
      color: average(fold => fold.color.balancedAccuracy),
    },
    warnings: {
      vision: runs.filter(run => run.visionWarning).length,
      color: runs.filter(run => run.colorWarning).length,
      total: runs.length,
    },
  };
}

export async function audit(datasets, embed, onProgress = () => {}, { includeExample = false } = {}) {
  const layouts = datasets.map(foldsOf);
  const vectors = new Map();
  const colors = new Map();
  const total = datasets.reduce((sum, dataset) => sum + dataset.items.length, 0);
  let processed = 0;
  function cacheEmbedding(key, pixels) {
    if (!vectors.has(key)) vectors.set(key, embed(pixels, SIDE));
    return vectors.get(key);
  }
  const results = [];
  let matchedControl;
  for (const [index, dataset] of datasets.entries()) {
    const rows = [];
    for (const item of dataset.items) {
      const { original, hidden, swapped, mask } = await item.views();
      const isLocal = dataset.id === 'local';
      const originalKey = JSON.stringify(['original', item.key]);
      const hiddenKey = JSON.stringify(['hidden', item.hiddenKey]);
      const swapKey = JSON.stringify([isLocal ? 'swap' : 'original', item.swapKey]);
      const clip = {
        original: await cacheEmbedding(originalKey, original),
        hidden: await cacheEmbedding(hiddenKey, hidden),
        swapped: await cacheEmbedding(swapKey, swapped),
      };
      if (!colors.has(originalKey)) colors.set(originalKey, backgroundColors(original, mask));
      rows.push({ key: item.key, fold: item.fold, group: item.group, label: item.label, clip, colors: colors.get(originalKey) });
      onProgress(++processed, total, dataset.title);
    }
    results.push(evaluate(rows, dataset, layouts[index], includeExample));
    if (dataset.id === 'matched') matchedControl = checkMatching(rows);
  }
  return { datasets: results, ...(matchedControl && { matchedControl }), embeddings: vectors.size };
}

function checkMatching(rows) {
  const groups = Map.groupBy(rows, row => row.group);
  let maxRgbMeanDelta = 0;
  let maxHistogramBinDelta = 0;
  for (const pair of groups.values()) {
    if (pair.length !== 2 || pair[0].label === pair[1].label) {
      throw new Error('A color-matched pair must contain both scene types.');
    }
    const [a, b] = pair.map(row => row.colors);
    for (const [i, value] of a.rgbMean.entries()) {
      maxRgbMeanDelta = Math.max(maxRgbMeanDelta, Math.abs(value - b.rgbMean[i]));
    }
    for (const [i, value] of a.histogram.entries()) {
      maxHistogramBinDelta = Math.max(maxHistogramBinDelta, Math.abs(value / a.count - b.histogram[i] / b.count));
    }
  }
  return { pairs: groups.size, maxRgbMeanDelta, maxHistogramBinDelta };
}

export function compareWarnings(result) {
  const healthy = result.datasets.find(dataset => dataset.id === 'healthy');
  const matched = result.datasets.find(dataset => dataset.id === 'matched');
  const total = healthy.warnings.total + matched.warnings.total;
  const withAI = healthy.warnings.total - healthy.warnings.vision + matched.warnings.vision;
  const withoutAI = healthy.warnings.total - healthy.warnings.color + matched.warnings.color;
  const passed = withAI > withoutAI &&
    matched.warnings.vision > matched.warnings.total / 2 &&
    healthy.warnings.vision < healthy.warnings.total / 2 &&
    matched.warnings.color < matched.warnings.total / 2;
  return { passed, withAI: { correct: withAI, total }, withoutAI: { correct: withoutAI, total } };
}
