# Dataset Lint Vision

Use a probe on CLIP image embeddings to check whether backgrounds alone can predict labels in a labeled image collection.

## How to try it

1. Open [Dataset Lint Vision](https://driedsandwich.github.io/dataset-lint-vision/) in Chrome or Edge on a computer.
2. Under **Color-matched shortcut**, select **View example**.
3. Compare the expected label with the probe's held-out predictions for the original image, the image with a flat gray background, and the image with a swapped background.

Select **Run benchmark** to recompute all three presets in the browser. The first run loads the 89.1 MB CLIP vision model. On the public GitHub Pages site, the first full run took **132 s** at desktop width and **157 s** at emulated mobile width, and a second run that reused the loaded model took **85 s**. [Live check](evidence/live-pages-check.md) Open **View held-out folds** under **Audit results**, or select **Download JSON** to save the report. [Timing evidence](evidence/readme-verification.md)

For your own images, open **Local folder format** in the footer, then select **Audit a local folder**. Include a root `manifest.json` and one aligned black-and-white PNG mask per image. White marks the subject. Provide 4–250 labeled images, at least two folds, and all labels in every fold. Use `group` to keep related images in the same fold.

## Benchmark results

| Dataset | CLIP balanced accuracy (original / hidden / swapped) | CLIP warning folds | Color warning folds | Color balanced accuracy |
| --- | --- | ---: | ---: | ---: |
| Color-matched shortcut | 95% / 50% / 5% | 5/5 | 0/5 | 50% |
| Healthy control | 97.5% / 100% / 97.5% | 0/5 | 1/5 | 48.3% |
| Original-color shortcut | 98.3% / 50% / 1.7% | 5/5 | 5/5 | 87.5% |

The maximum browser RGB mean delta and the maximum 64-bin histogram delta were both zero across 60 matched pairs. Both benchmark runs with cross-origin isolation returned the same fold scores. [Benchmark measurements](evidence/core/browser-runs.json) · [Evaluation protocol](evidence/core/protocol.md)

The quantized CLIP ViT-B/32 vision encoder maps each image to a 512-dimensional embedding. A nearest-centroid probe learns from the original images in the training folds and scores all three views of the held-out fold. Balanced accuracy gives each label equal weight and is averaged across folds. The CLIP warning rule requires the original score to be at least 20 percentage points above chance and to drop by at least 20 points on flat gray. The non-AI baseline uses background pixels alone, comparing mean RGB and a joint RGB histogram.

## Browser verification

With cross-origin isolation via COOP/COEP, the benchmark took **49.66 s** on the first run and **46.25 s** on the second run, which reused the loaded model. The app relies on server-set COOP/COEP headers for isolation and has no service worker or other workaround. GitHub Pages serves the app without custom COOP/COEP headers, so it uses one WebAssembly thread there. [Isolated benchmark](evidence/core/browser-runs.json) · [Hosting and timing evidence](evidence/readme-verification.md)

All 686 observed browser requests in the non-isolated check stayed within the project subpath. The lowest measured text contrast was 6.92:1, and the lowest measured control-border or focus contrast was 3.95:1. Axe could not measure some clipped cells in the horizontally scrollable mobile fold table. A follow-up using the recorded results confirmed keyboard scrolling and measured a minimum of 11.67:1 across all 42 cells of the first fold table. [Verification report](evidence/ui-verification.json)

- Desktop (1440 × 900) [Initial view](screens/desktop-initial.png) · [Example](screens/desktop-example.png)
- Mobile (390 × 844) [Initial view](screens/mobile-initial.png) · [Example](screens/mobile-example.png)

## Limitations

- The primary comparison covers ten sample fold decisions across five healthy and five color-matched shortcut folds. The CLIP probe made **10/10** correct warning or clear decisions, and the non-AI color baseline made **4/10**. The baseline missed all five color-matched shortcut folds and raised a false warning on one healthy fold. The comparison covers these ten decisions; results on other collections depend on their images, masks and grouping.
- The benchmark uses deliberately composited pets, two scene types, precise masks, and overlapping training partitions. A clear result means no fold met the warning rule. Local audit quality depends on aligned masks and appropriate grouping. Swapped backgrounds can show visible fill artifacts.
- This is a research prototype for auditing image collections. Use English labels. Do not use it with human faces, images of people, or for surveillance. [OpenAI CLIP model card](https://github.com/openai/CLIP/blob/main/model-card.md)
- Runtime and memory use depend on the browser, device, and connection. The app uses WebAssembly SIMD, OffscreenCanvas, and `Map.groupBy`. Browser checks used headless Chromium, first on localhost at the repository subpath and then on the public GitHub Pages site on 1 December 2026. On the public site, the example, the benchmark, the fold tables and the JSON export completed at desktop and mobile sizes with no console errors or failed requests. Physical phones, other browsers and screen readers were outside the tested set. [Live check](evidence/live-pages-check.md)

## Sources and licenses

- **Oxford-IIIT Pet**, Omkar M. Parkhi, Andrea Vedaldi, Andrew Zisserman, and C. V. Jawahar, *Cats and Dogs*, CVPR 2012. Oxford lists CC BY-SA 4.0 and the original photo owners retain copyright. The bundled pet cutouts and their composites use the same terms. The direct download timed out, so the benchmark uses images from a public mirror. The selected annotations were checked against Oxford's archive. [Oxford release](https://www.robots.ox.ac.uk/~vgg/data/pets/) · [Public mirror](https://huggingface.co/datasets/antokun/The-Oxford-IIIT-Pet-Dataset-With-Annotations) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [Attribution and changes](data/ATTRIBUTION.txt) · [Image manifest](data/manifest.json)
- **EuroSAT RGB**, Patrick Helber, Benjamin Bischke, Andreas Dengel, and Damian Borth. MIT. The scenes come from Sentinel-2 imagery processed by the EuroSAT authors, then resized and, for some samples, tone-matched for this benchmark. [Dataset release](https://zenodo.org/records/7711810) · [License copy](data/LICENSE-EuroSAT.txt)
- **Xenova CLIP ViT-B/32**, an ONNX conversion of OpenAI's CLIP. MIT. The upstream OpenAI CLIP model card identifies AI researchers as the primary intended users and states, “Any deployed use case of the model - whether commercial or not - is currently out of scope.” [OpenAI CLIP model card](https://github.com/openai/CLIP/blob/main/model-card.md) · [Xenova model card](https://huggingface.co/Xenova/clip-vit-base-patch32) · [License copy](models/Xenova/clip-vit-base-patch32/LICENSE)
- **Transformers.js 3.8.1** (Apache 2.0) and **ONNX Runtime Web** (MIT). [Transformers.js license](vendor/LICENSE) · [ONNX Runtime license](vendor/ONNX-Runtime-LICENSE.txt) · [Third-party notices](vendor/ONNX-Runtime-ThirdPartyNotices.txt)
- **Verification dependencies** are Playwright (Apache 2.0) and axe-core (MPL 2.0). [Dependency lockfile](package-lock.json)

Contains modified Copernicus Sentinel data. The EuroSAT authors do not state the acquisition year. Their images come from Sentinel-2A, which launched in June 2015, and the dataset was first released in 2017.

License: [MIT](LICENSE) for the code and text written for this project. The models, datasets, libraries and other third-party material listed above, including copies and images made from them in this repository, keep their own terms.

## Built with AI

This project was built with AI tools. The AI-generated parts are:
- Code, evaluation scripts, browser checks and this README: written by OpenAI Codex (GPT-6.2 Sol) running as a coding agent.
- Planning, the design of the tests against non-AI baselines, and review of the results: Claude (Anthropic) agents.
- Interface mock-ups used to choose the layout and colours: generated with Codex's image tool.
- The project idea was chosen from candidates proposed by several AI models (Claude, GPT, Grok and Gemini) and ranked against the hackathon's published judging criteria.

Pre-existing components are the models, datasets and libraries listed under Sources and licenses. Everything else in this repository was written during AI OpenBuild, starting on 30 November 2026.

## Reproduce locally

```sh
BASE_PATH=/dataset-lint-vision/ npm start
```

```sh
npm ci
npx playwright install chromium
npm run measure
npm run verify
```
