export const MODEL_ID = 'Xenova/clip-vit-base-patch32';

export async function createEncoder() {
  const { CLIPImageProcessor, CLIPVisionModelWithProjection, RawImage, env } =
    await import('../vendor/transformers.min.js');
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  env.localModelPath = new URL('../models/', import.meta.url).href;
  env.useBrowserCache = false;
  const wasm = env.backends.onnx.wasm;
  wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;
  wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 1, 2) : 1;
  wasm.proxy = false;

  const processor = await CLIPImageProcessor.from_pretrained(MODEL_ID, { local_files_only: true });
  const model = await CLIPVisionModelWithProjection.from_pretrained(MODEL_ID, {
    dtype: 'q8', device: 'wasm', local_files_only: true,
  });

  return async (rgb, side) => {
    const image = new RawImage(new Uint8ClampedArray(rgb), side, side, 3);
    const { pixel_values } = await processor(image);
    const { image_embeds } = await model({ pixel_values });
    const { data, dims } = image_embeds;
    if (dims.length !== 2 || dims[0] !== 1 || dims[1] !== 512) {
      throw new Error('CLIP returned an unexpected embedding shape.');
    }
    const length = Math.hypot(...data);
    if (!Number.isFinite(length) || length === 0) throw new Error('CLIP returned an invalid embedding.');
    return Float32Array.from(data, value => value / length);
  };
}
