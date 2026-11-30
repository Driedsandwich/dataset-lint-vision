export const SIDE = 224;
const PIXELS = SIDE * SIDE;
const NEUTRAL = 127;

export async function readPixels(blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  try {
    context.drawImage(bitmap, 0, 0, SIDE, SIDE);
    return context.getImageData(0, 0, SIDE, SIDE).data;
  } finally {
    bitmap.close();
  }
}

export function rgbFromRgba(rgba) {
  const rgb = new Uint8Array(PIXELS * 3);
  for (let p = 0; p < PIXELS; p++) {
    rgb[p * 3] = rgba[p * 4];
    rgb[p * 3 + 1] = rgba[p * 4 + 1];
    rgb[p * 3 + 2] = rgba[p * 4 + 2];
  }
  return rgb;
}

export function composite(foreground, mask, background) {
  const result = background ? background.slice() : new Uint8Array(PIXELS * 3).fill(NEUTRAL);
  for (let p = 0; p < PIXELS; p++) {
    if (mask[p]) {
      const i = p * 3;
      result[i] = foreground[i];
      result[i + 1] = foreground[i + 1];
      result[i + 2] = foreground[i + 2];
    }
  }
  return result;
}

// Fill holes with the nearest visible donor background in Manhattan distance.
export function fillDonorBackground(image, mask) {
  const source = new Int32Array(PIXELS).fill(-1);
  const queue = new Int32Array(PIXELS);
  let tail = 0;
  for (let p = 0; p < PIXELS; p++) {
    if (!mask[p]) {
      source[p] = p;
      queue[tail++] = p;
    }
  }
  const add = (neighbor, pixel) => {
    if (source[neighbor] >= 0) return;
    source[neighbor] = source[pixel];
    queue[tail++] = neighbor;
  };
  for (let i = 0; i < tail; i++) {
    const pixel = queue[i];
    if (pixel >= SIDE) add(pixel - SIDE, pixel);
    if (pixel < PIXELS - SIDE) add(pixel + SIDE, pixel);
    if (pixel % SIDE > 0) add(pixel - 1, pixel);
    if (pixel % SIDE < SIDE - 1) add(pixel + 1, pixel);
  }
  const background = image.slice();
  for (let p = 0; p < PIXELS; p++) {
    if (!mask[p]) continue;
    const offset = source[p] * 3;
    background[p * 3] = image[offset];
    background[p * 3 + 1] = image[offset + 1];
    background[p * 3 + 2] = image[offset + 2];
  }
  return background;
}

export function backgroundColors(rgb, mask) {
  const means = [0, 0, 0];
  const histogram = new Uint32Array(64);
  let count = 0;
  for (let p = 0; p < PIXELS; p++) {
    if (mask[p]) continue;
    const r = rgb[p * 3];
    const g = rgb[p * 3 + 1];
    const b = rgb[p * 3 + 2];
    means[0] += r;
    means[1] += g;
    means[2] += b;
    histogram[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]++;
    count++;
  }
  if (count === 0) throw new Error('The color comparison needs a visible background.');
  const vector = Float64Array.from([
    ...means.map(value => value / (count * 255 * Math.sqrt(3))),
    ...Array.from(histogram, value => Math.sqrt(value / count)),
  ]);
  return { vector, count, rgbMean: means.map(value => value / count), histogram };
}
