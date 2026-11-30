# Live GitHub Pages check

Date: 1 December 2026. Site: https://driedsandwich.github.io/dataset-lint-vision/ . Browser: headless Chromium 156.0.8078.4 (Playwright), a fresh browser context with an empty cache. Viewports: desktop 1440 × 900 and touch-enabled mobile emulation 390 × 844.

| Measurement | Desktop | Mobile |
| --- | ---: | ---: |
| Page opened to recorded predictions shown and **View example** usable, first visit | 2.01 s | 0.32 s |
| Same, repeat visit in the same context | 0.13 s | 0.23 s |
| **Run benchmark** to completion, first run | 132.0 s | 156.6 s |
| **Run benchmark** to completion, second run reusing the loaded model | 84.6 s | — |
| Model initialisation, first run | 7.41 s | 2.47 s |

- Console errors: 0. Failed requests (request failures and HTTP 400 or above): 0, across both viewports.
- Keyboard only: the example comparison, the benchmark, the fold tables and the JSON export were completed at both viewports. At mobile width the fold table was scrolled with the keyboard.
