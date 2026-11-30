# README verification

## Timing and hosting

| Recorded run | Cross-origin isolation | Benchmark time |
| --- | --- | ---: |
| First run with a cold model | Yes | 49.66 s |
| Second run reusing the loaded model | Yes | 46.25 s |
| First completed run at desktop width | No | 204 s |
| First completed run at emulated mobile width | No | 228 s |

The isolated report uses `rounds[].seconds` for the full benchmark and `rounds[].wasWarm` for model reuse. It records one 89,117,001-byte model response across both runs. The non-isolated report uses `viewports.desktop.benchmark.seconds` and `viewports.mobile.benchmark.seconds`. Each completed run used a separate browser context. [Isolated report](core/browser-runs.json) · [Non-isolated report](ui-verification.json)

The HTML loads the main module, which starts a dedicated worker. Inspection found no service worker registration or other isolation workaround. The worker uses one WebAssembly thread when `self.crossOriginIsolated` is false. The localhost server can set COOP/COEP for the isolated benchmark. GitHub Pages does not offer custom COOP/COEP headers for this app, so the local non-isolated results support a public-site estimate of about 3–4 minutes. The public-site timings measured on 1 December 2026 are in [live-pages-check.md](live-pages-check.md): 132.0 s for the first desktop run, 84.6 s for the second, and 156.6 s for the first mobile-width run. [HTML entry point](../index.html) · [Main module](../app/main.mjs) · [WASM setup](../app/clip.mjs) · [Local server](../scripts/serve.mjs)

Reruns on localhost reproduced the recorded fold scores. `npm run measure` took 48.56 s on the first isolated run and 46.01 s on the second. `npm run verify` took 89.09 s at desktop width and 82.02 s at emulated mobile width without isolation. The public-site estimate in the README uses the original measurements in the table.

## Probe and benchmark scope

The benchmark fits a nearest-centroid probe to CLIP image embeddings from the training folds and scores it on held-out original, gray-background, and swapped-background images. The primary comparison covers five healthy folds and five color-matched shortcut folds. The probe made 10/10 correct warning or clear decisions. The non-AI color baseline made 4/10, missing all five shortcut folds and falsely flagging one healthy fold. The comparison covers these ten decisions. [Evaluation protocol](core/protocol.md) · [Recorded fold results](core/browser-runs.json)

The bundled model card identifies OpenAI CLIP ViT-B/32 as the base model. The upstream model-card quotation in the README was checked against the OpenAI CLIP model card on 1 December 2026. [Bundled model card](../models/Xenova/clip-vit-base-patch32/README.md) · [OpenAI CLIP model card](https://github.com/openai/CLIP/blob/main/model-card.md)

## EuroSAT acquisition year

The bundled EuroSAT license gives 2023 as the copyright year. The bundled attribution and manifest identify the data and scene sources without stating the Sentinel-2 acquisition year. The EuroSAT GitHub repository, the arXiv paper (1709.00029) and the Zenodo record also give no acquisition dates (checked 1 December 2026). The paper states that the images were taken by Sentinel-2A, which launched in June 2015. The README therefore gives the Copernicus attribution without a year and explains why. [EuroSAT license](../data/LICENSE-EuroSAT.txt) · [Attribution](../data/ATTRIBUTION.txt) · [Image manifest](../data/manifest.json)
