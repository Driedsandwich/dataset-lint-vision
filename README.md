# Dataset Lint Vision

Check whether an image classifier relies on backgrounds as a shortcut. Compare the same held-out subjects with their original, flat gray, and swapped backgrounds. The benchmark runs in the browser with bundled CLIP weights.

## Try the sample

1. Open the published project at `/dataset-lint-vision/` on your GitHub Pages host. For a local preview, run `BASE_PATH=/dataset-lint-vision/ npm start` and open [the local preview](http://127.0.0.1:4173/dataset-lint-vision/). Node.js serves the files locally. The preview requires no npm install.
2. Under **Color-matched shortcut**, choose **View example** to see the expected label and the three held-out predictions. Use **Close example** or Esc to return.
3. Choose **Run benchmark** to recompute all three presets. Open the held-out folds in **Audit results** or select **Download JSON** to save the full report.

For your own images, open **Local folder format** in the footer, then select **Audit a local folder**. Include a root `manifest.json` and one aligned black-and-white PNG mask per image. White marks the subject. Provide 4–250 labeled images, at least two folds, and all labels in every fold. Use `group` to keep related images in the same fold.

## Benchmark results

| Dataset | CLIP balanced accuracy (original / hidden / swapped) | CLIP warning folds | Color warning folds | Color balanced accuracy |
| --- | --- | ---: | ---: | ---: |
| Color-matched shortcut | 95% / 50% / 5% | 5/5 | 0/5 | 50% |
| Healthy control | 97.5% / 100% / 97.5% | 0/5 | 1/5 | 48.3% |
| Original-color shortcut | 98.3% / 50% / 1.7% | 5/5 | 5/5 | 87.5% |

The supplied benchmark scored **10/10 correct warning decisions with CLIP** (`with_ai` = 1.0) and **4/10 with the color baseline** (`without_ai` = 0.4) across the five healthy and five color-matched folds. The maximum browser RGB mean delta and 64-bin histogram delta were both zero across 60 matched pairs. Both core runs returned the same fold scores. Their recorded `browser_seconds` were **49.65565999996662** and **46.25354000002146**. [Original benchmark measurements](evidence/core/browser-runs.json) · [Evaluation protocol](evidence/core/protocol.md)

The quantized CLIP ViT-B/32 vision encoder maps each image to a 512-dimensional embedding. A nearest-centroid classifier learns from the original images in the training folds and scores all three views of the held-out fold. Balanced accuracy gives each label equal weight and is averaged across folds. The CLIP warning rule requires the original score to exceed chance by at least 20 percentage points and to drop by at least 20 points on flat gray. The separate color baseline uses background mean RGB and a joint RGB histogram.

## Limits

- The benchmark uses deliberately composited pets, two scene types, precise masks, and overlapping training partitions. The fold scores describe this sample and the fitted classifier. A clear result means no fold met the warning rule.
- Local audit quality depends on aligned masks and appropriate grouping. Swapped donor backgrounds can show visible fill artifacts.
- The first run fetches an 89,117,001-byte model from the same site. Runtime and memory use depend on the browser, device, and connection. The app uses WebAssembly SIMD, OffscreenCanvas, and `Map.groupBy`. It uses one WebAssembly thread on hosts without cross-origin isolation.
- Release verification used headless Chromium over localhost at the repository subpath with mobile emulation. A live GitHub Pages deployment, physical phones, other browsers, and screen readers are unverified.

## Sources and licenses

- **Oxford-IIIT Pet**, Omkar M. Parkhi, Andrea Vedaldi, Andrew Zisserman, and C. V. Jawahar, *Cats and Dogs*, CVPR 2012. Oxford lists CC BY-SA 4.0 and the original photo owners retain copyright. The bundled pet cutouts and their composites use the same terms. The core's direct image download timed out. A public mirror supplied the images, and the selected annotations were checked against Oxford's archive. [Oxford release](https://www.robots.ox.ac.uk/~vgg/data/pets/) · [Public mirror](https://huggingface.co/datasets/antokun/The-Oxford-IIIT-Pet-Dataset-With-Annotations) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [Attribution and changes](data/ATTRIBUTION.txt) · [Image manifest](data/manifest.json)
- **EuroSAT RGB**, Patrick Helber, Benjamin Bischke, Andreas Dengel, and Damian Borth. MIT. The scenes contain modified Copernicus Sentinel data. They were processed by the EuroSAT authors, then resized and, for some samples, tone-matched for this benchmark. [Dataset release](https://zenodo.org/records/7711810) · [License copy](data/LICENSE-EuroSAT.txt)
- **Xenova CLIP ViT-B/32**, an ONNX conversion of OpenAI's CLIP. MIT. [Model card](https://huggingface.co/Xenova/clip-vit-base-patch32) · [License copy](models/Xenova/clip-vit-base-patch32/LICENSE)
- **Transformers.js 3.8.1** (Apache 2.0) and **ONNX Runtime Web** (MIT). [Transformers.js license](vendor/LICENSE) · [ONNX Runtime license](vendor/ONNX-Runtime-LICENSE.txt) · [Third-party notices](vendor/ONNX-Runtime-ThirdPartyNotices.txt)
- **Verification dependencies** are Playwright (Apache 2.0) and axe-core (MPL 2.0). [Dependency lockfile](package-lock.json)

License: to be added

## AI authorship disclosure

OpenAI Codex wrote the supplied interface HTML, CSS, browser interactions, held-out example reporting, verification scripts, and README. For this release, Codex applied the supplied palette values, arranged the static files for GitHub Pages, and updated the preview and verification scripts and README. The supplied core provided the model, datasets, compositing, scoring, and recorded results. The release checks and screenshots come from actual browser runs.

## Publish and verify

Copy the contents of this directory to the root of the public `dataset-lint-vision` repository, including `.nojekyll`. Push with Git, then choose the publishing branch and **/ (root)** in **Settings → Pages**. All browser assets, including the worker, WebAssembly runtime, and model weights, load from the project subpath. [Publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site) · [Git file limits](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github) · [Pages site limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) · [Release inventory](summary.json)

```sh
npm ci
npx playwright install chromium
npm run verify
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an installed Chromium. The check runs the benchmarks with the keyboard, compares results and example predictions with the supplied measurements, verifies JSON export and a local-folder fixture, and measures text, control border, and focus contrast. [Verification report](evidence/ui-verification.json) · [WCAG text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [WCAG non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

In the release check, headless Chromium reproduced the benchmark in 204.08 s at desktop width and 227.63 s at mobile width. All 686 observed browser requests stayed within the project subpath. The lowest measured text contrast was 6.92:1. The lowest control border or focus contrast was 3.95:1. Axe could not measure some clipped cells in the horizontally scrollable mobile fold table. A follow-up using the recorded results confirmed keyboard scrolling and measured 11.67:1 across all 42 cells of the first fold table. [Verification report](evidence/ui-verification.json)

- Desktop 1440 × 900 [Initial](screens/desktop-initial.png) · [Example](screens/desktop-example.png)
- Mobile 390 × 844 [Initial](screens/mobile-initial.png) · [Example](screens/mobile-example.png)
