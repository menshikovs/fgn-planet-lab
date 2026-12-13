# FGN Planet Lab

[Open the public demo](https://menshikovs.github.io/fgn-planet-lab/)

Compare Perlin, classical skew Simplex and Factorized Gradient Noise (FGN) on the same procedural planet or raw noise slice. The browser evaluates the three fields live using Rust compiled to WebAssembly, with Web Workers for field generation and WebGL 2 for the planet view. The static site needs no account or backend.

![Desktop planet comparison with the settings sidebar](screenshots/v0.3/after/settings-desktop-default.png)

[Raw noise comparison](screenshots/v0.3/after/settings-raw-noise.png) · [Mobile settings drawer](screenshots/v0.3/after/settings-mobile-drawer.png) · [Benchmark graphs](screenshots/v0.3/after/benchmark-section.png)

## What to explore

- Select dimensions from 3D to 16D. In Planet mode, standard geography and terrain detail use 3D. Temperature, humidity and cloud noise use the selected dimension. Raw noise evaluates the selected dimension on a shared slice and color scale.
- Choose Scalar, Quaternion or Octonion Tree under **FGN model**. Scalar and Quaternion offer ranks 1, 2, 4, 8 and 16. Octonion Tree uses rank 1.
- Run the browser benchmarks to compare fresh evaluations and FGN cache updates on deterministic, matched samples. Download the CSV to inspect repetition counts and timings. Results depend on the browser, device and workload.
- At larger dimensions, the browser may pause Perlin to keep the site responsive. The tested Simplex formulation can return many zeros when its local support is sparse. Planet summaries report zero-valued cloud-noise samples. Raw summaries report zero-valued slice samples.

For the coordinate conventions, amplitude calibration, measurement boundaries and diagnostic fixtures, see the [comparison methodology](docs/comparative-noise.md). The implementation uses the [published FGN 0.1.0 core](https://docs.rs/factorized-noise/0.1.0/factorized_noise/). See the [research article](https://doi.org/10.5281/zenodo.25058208) and [upstream source](https://github.com/menshikovs/factorized-noise).

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

The checked-in WebAssembly binary supports local development without a Rust toolchain. To build and verify the site:

```sh
npx playwright install chromium firefox webkit
npm test
```

The regression suite serves the production output under `/fgn-planet-lab/`. It checks the browser comparison, historical FGN fixtures, analytic gradients, cache sequences and benchmark output. GitHub Pages publishes the verified `dist/` artifact from the [Pages workflow](.github/workflows/pages.yml).
