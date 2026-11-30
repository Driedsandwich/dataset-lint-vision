import { SIDE, composite, fillDonorBackground, readPixels, rgbFromRgba } from './images.mjs';

export const PRESETS = [
  {
    id: 'healthy',
    title: 'Healthy control',
    caption: 'Cat and dog labels are independent of the scene.',
    expectedWarning: false,
  },
  {
    id: 'matched',
    title: 'Color-matched shortcut',
    caption: 'Scene type determines the label. The background color distribution is matched within each pair.',
    expectedWarning: true,
  },
  {
    id: 'natural',
    title: 'Original-color shortcut',
    caption: 'Scene type determines the label. The scenes retain their original colors.',
    expectedWarning: true,
  },
];

const dataRoot = new URL('../data/', import.meta.url);
async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load ' + url.pathname + ' (HTTP ' + response.status + ').');
  return response.blob();
}

export async function demoData() {
  const manifest = await (await load(new URL('manifest.json', dataRoot))).text().then(JSON.parse);
  const photos = new Map();
  const cache = new Map();
  const memo = (file, project) => {
    if (!cache.has(file)) {
      cache.set(file, load(new URL(file, dataRoot)).then(readPixels).then(project));
    }
    return cache.get(file);
  };
  for (const group of manifest.groups) {
    for (const tone of ['matched', 'natural']) {
      const pet = () => memo(group.foreground, rgba => ({
        foreground: rgbFromRgba(rgba),
        mask: Uint8Array.from({ length: SIDE * SIDE }, (_, p) => rgba[p * 4 + 3] > 127 ? 1 : 0),
      }));
      for (const [sceneIndex, scene] of group.scenes.entries()) {
        const other = group.scenes[1 - sceneIndex];
        const key = [group.id, tone, sceneIndex].join('/');
        const otherKey = [group.id, tone, 1 - sceneIndex].join('/');
        photos.set(key, {
          key, group: group.id, fold: group.fold, species: group.species, scene: scene.label,
          hiddenKey: group.id + '/hidden', swapKey: otherKey,
          async views() {
            const { foreground, mask } = await pet();
            const [background, swapped] = await Promise.all([
              memo(scene[tone], rgbFromRgba), memo(other[tone], rgbFromRgba),
            ]);
            return {
              original: composite(foreground, mask, background),
              hidden: composite(foreground, mask),
              swapped: composite(foreground, mask, swapped),
              mask,
            };
          },
        });
      }
    }
  }
  return PRESETS.map(preset => {
    const tone = preset.id === 'natural' ? 'natural' : 'matched';
    const items = [...photos.values()].filter(photo => photo.key.split('/')[1] === tone).map(photo => ({
      ...photo, label: preset.id === 'healthy' ? photo.species : photo.scene,
    }));
    return { ...preset, items };
  });
}

function cleanPath(path) {
  return typeof path === 'string' && path.length <= 240 &&
    path.split('/').every(part => part && part !== '.' && part !== '..' && !part.includes('\\'));
}

export async function localData(files) {
  const byPath = new Map(files.map(file => [
    file.webkitRelativePath.split('/').slice(1).join('/') || file.name, file,
  ]));
  const manifestFile = byPath.get('manifest.json');
  if (!manifestFile) throw new Error('Choose a folder with manifest.json at its root.');
  if (manifestFile.size > 200_000) throw new Error('manifest.json is too large.');
  const manifest = JSON.parse(await manifestFile.text());
  if (!Array.isArray(manifest?.items) || manifest.items.length < 4 || manifest.items.length > 250) {
    throw new Error('The manifest needs 4–250 items.');
  }
  const cache = new Map();
  const groups = new Map();
  const unique = new Set();
  const items = manifest.items.map((item, index) => {
    const { image, mask, label, fold, group = image } = item ?? {};
    if (!cleanPath(image) || !cleanPath(mask) || !byPath.has(image) || !byPath.has(mask) ||
        typeof label !== 'string' || !label.trim() || label.length > 80 ||
        !Number.isInteger(fold) || fold < 0 || fold > 9 ||
        typeof group !== 'string' || !group.trim() || group.length > 240) {
      throw new Error('Check image, mask, label, fold and group for item ' + (index + 1) + '.');
    }
    if (unique.has(image)) throw new Error('Each image path must appear once.');
    unique.add(image);
    if (groups.has(group) && groups.get(group) !== fold) {
      throw new Error('Related images must share one fold: ' + group);
    }
    groups.set(group, fold);
    const getPixels = () => {
      if (!cache.has(image)) {
        cache.set(image, Promise.all([readPixels(byPath.get(image)), readPixels(byPath.get(mask))])
          .then(([rgba, maskRgba]) => {
            const bits = Uint8Array.from({ length: SIDE * SIDE }, (_, p) =>
              maskRgba[p * 4] > 127 && maskRgba[p * 4 + 3] > 127 ? 1 : 0);
            const coverage = bits.reduce((sum, pixel) => sum + pixel, 0);
            if (!coverage || coverage === bits.length) {
              throw new Error('Mask must identify both foreground and background: ' + mask);
            }
            const rgb = rgbFromRgba(rgba);
            return { rgb, bits, background: fillDonorBackground(rgb, bits) };
          }));
      }
      return cache.get(image);
    };
    return { key: image, group, fold, label: label.trim(), getPixels };
  });
  for (const item of items) {
    const donor = items.find(other => other.fold === item.fold && other.label !== item.label && other.group !== item.group);
    if (!donor) throw new Error('Each item needs a different-label, different-group donor in its fold.');
    item.hiddenKey = item.key + '/hidden';
    item.swapKey = JSON.stringify([item.key, donor.key]);
    item.views = async () => {
      const [{ rgb, bits }, { background }] = await Promise.all([item.getPixels(), donor.getPixels()]);
      return {
        original: rgb, hidden: composite(rgb, bits), swapped: composite(rgb, bits, background), mask: bits,
      };
    };
  }
  const title = typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim().slice(0, 100) : 'Local dataset';
  return { id: 'local', title, items };
}
