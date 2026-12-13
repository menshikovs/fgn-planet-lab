# FGN Planet Lab v0.3.0 - Final UX and Scientific Presentation Audit

Audit date: 2026-12-12

## Scope

This update presents the existing Perlin, classical skew-simplex Simplex, and Factorized Gradient Noise implementations in a public-facing browser comparison. It adds a clearer first visit, visible dimension and representation controls, grouped settings, plain-language explanations, and progressive technical detail. The published FGN dependency remains pinned to `factorized-noise = 0.1.0`. No FGN core or baseline noise algorithm was changed. No public deployment was performed.

The page describes dimensions above 3D and 4D as additional procedural inputs such as time, temperature, humidity, and variation controls. Those controls change the field while the planet stays in 3D; they are not physical weather simulation.

## Scientific presentation

The comparison now distinguishes raw variance, the applied amplitude gain, and actual variance after gain. The gain targets a standard deviation of 0.22 through 6D. Above 6D the 6D gain is reused, so this is not exact variance matching. Raw noise uses one fixed color range from -0.55 to +0.55 without per-algorithm rescaling. Degenerate fields retain unit gain and are not amplified into apparently meaningful output.

Raw-mode Simplex support uses the displayed slice samples. Planet-mode coverage is measured in a separately timed probe at the current mesh vertices using the cloud field's packed coordinates. The page reports exact-zero outputs separately from samples with contributing vertices; cancellation can produce an exact zero even when a vertex contributes. The displayed evidence is for this classical skew-simplex formulation and the sampled coordinates, not all Simplex variants. The extra probe time is excluded from noise evaluation time and is identified separately.

Claims are scoped to the tested implementations: fresh FGN evaluation scales linearly with dimension at fixed rank; conventional cubic Perlin interpolation enumerates exponentially many corners; this tested classical skew-simplex formulation loses high-dimensional support; Scalar FGN single-coordinate updates can be amortized constant-time in dimension at fixed rank; whole-planet updates still depend on sampled points. FGN is not universally faster in low-dimensional workloads. Measured performance depends on device, browser, and workload.

## Validation results

`npm test` passed on the final state:

- TypeScript typecheck and Vite production build passed. Vite reports the existing 545 kB minified main chunk size warning; the build completes successfully.
- Unit tests: 11 passed, 0 failed.
- Production browser journeys: 11 passed, including first-render timing, shared controls, stale-worker rejection, exact raw-slice reproducibility, workload limits, Reset and seed behavior, responsive mobile layout, and adaptive benchmarks.
- Historical verification: all 820 FGN point cases, analytic gradients, R fixtures, and 12 cache sequences passed with the existing `1e-12` tolerance. Maximum value error was `8.882e-16`; maximum gradient error `5.773e-15`; maximum cache error `3.331e-16`; maximum R parity error `6.395e-14`; maximum coordinate error was zero.
- Benchmark artifacts contain 340 rows, including 330 timed trials; all 330 met the 60 ms accumulated timing target. The separate ordinary Scalar cache windows also met the target in all 65 eligible measurements. Rows retain actual repetitions, evaluated sample counts, elapsed time, checksums, and verification errors.
- Browser smoke checks rendered Planet and Raw noise in Chromium 158.0.8127.109, Firefox 146.0.1, and WebKit 26.0. Chromium's first live comparison was ready in 993 ms in this run. These figures describe this test machine only.
- The 390 x 844 CSS-pixel mobile emulation had no horizontal overflow. A physical phone and a human usability study were not part of this audit.

## Artifacts

- [Matched before/after screenshots and v0.3 views](screenshots/v0.3/)
- [Adaptive benchmark CSV](benchmarks/v0.3-benchmark-confirmation.csv)
- [Browser and numerical verification results](benchmarks/v0.3-browser-results.json)
- [Comparison methodology and diagnostic notes](docs/comparative-noise.md)
- [Release checklist](RELEASE_CHECKLIST.md)

The package is prepared for local review. It has not been deployed publicly.

## Final performance presentation refinement

The card footer now presents three live values aligned across Perlin, Simplex and FGN: synchronous noise computation, total generation, and the share of zero-valued samples with a thin proportional bar. Simplex reports the measured share and explains when its sampled field loses structure. The note identifies zero share as a sparsity indicator rather than an overall quality score. A neutral variation note appears when the sample remains supported. The displayed percentages come from the current raw slice or the current planet cloud-layer sample coordinates, not a fixed benchmark fixture.

### Timing boundary

Noise computation sums only synchronous `Sampler.batch` calls. It excludes amplitude multiplication and all other pipeline work. Total generation includes a cold normalization calibration when one is needed, the generation field work, and output preparation. For raw noise, output preparation includes statistics and the pixel buffer. For planets, it includes field calculations and mesh-packet preparation. Total generation subtracts cooperative `setTimeout(0)` yields and worker progress-message dispatch. It also excludes UI debounce, worker queue/initial handoff, the separate coordinate-update and typed-array probes, result delivery to the main thread, canvas painting, GPU upload, and rendering. The separate coverage probe is timed outside total generation. Technical details show these boundaries, calibration time, excluded waits, progress dispatch, main-thread delivery, mesh-topology setup, and the noise versus non-noise pipeline work.

The earlier large wall-time gap came partly from timing non-generation setup probes and cooperative yields. In the final Chromium run, for example, the 10D raw Simplex slice took 3.6 ms in sampler calls and 5.3 ms for the defined generation pipeline; FGN took 6.4 ms and 8.0 ms respectively. The sampled Simplex slice was 49.5% exact zero, displayed as 50%. These are individual live UI measurements, not controlled timing distributions and not evidence of algorithmic superiority. The repeated benchmark harness and CSV methodology remain unchanged.

### Benchmark graphs

Timing series now use the requested encodings consistently in graph lines, markers, legends, toggles, and tooltips: Perlin gold solid circle; Simplex lavender solid circle; FGN fresh turquoise solid circle; FGN amortized blue dashed square; FGN ordinary cache pink dotted diamond. Sparse Simplex points retain hollow markers. Logarithmic scaling, measured coordinates, series visibility, and CSV export are unchanged. No datapoints are shifted. The update graph says Perlin and Simplex are fresh evaluations and FGN includes fresh and cached updates.

### Final verification

`npm test` passed after the final changes: typecheck, production build, 11 unit tests, and 11 production browser journeys. Historical verification retained all 820 FGN point cases, analytic gradients, R fixtures, and 12 cache sequences under the existing `1e-12` tolerance. Maximum value error was `8.882e-16`, gradient error `5.773e-15`, cache error `3.331e-16`, and R parity error `6.395e-14`.

The browser audit captured and inspected 3D, 5D, 8D, 10D, and 16D views, both timing graphs, the mobile layout, and the sparse Simplex and Perlin workload-limit states. Planet and Raw noise smoke checks passed in Chromium 158.0.8127.109, Firefox 146.0.1, and WebKit 26.0. The adaptive benchmark CSV still contains 340 rows, including 330 timed trials and the ordinary cache records; the checked-in methodology and CSV export path were not changed.

The production build succeeds with Vite's existing large-chunk warning (549 kB minified main JavaScript). No FGN core, noise algorithm, normalization implementation, benchmark sample, or public deployment was changed.

- [Desktop 3D first view](screenshots/v0.3/after/desktop-1440x1000.png)
- [5D summary](screenshots/v0.3/after/planet-5d.png)
- [8D summary](screenshots/v0.3/after/planet-8d.png)
- [10D Simplex sparse field](screenshots/v0.3/after/simplex-10d-sparse.png)
- [16D Perlin workload limit](screenshots/v0.3/after/perlin-16d-workload-limit.png)
- [Dimension scaling graph](screenshots/v0.3/after/benchmark-dimension-scaling.png)
- [Coordinate update graph](screenshots/v0.3/after/benchmark-coordinate-update.png)
- [Mobile benchmark graphs](screenshots/v0.3/after/benchmark-mobile.png)
- [Browser timing and presentation result record](benchmarks/v0.3-browser-results.json)

## Planet-mode dimensionality audit

The selected dimension in Planet mode applies to the environmental noise inputs; it does not describe every layer in the rendered planet. In the comparison pipeline, continental mass, continent relief, mountain relief, standard terrain detail, and microtexture use 3D coordinates. Temperature and humidity noise, cloud coverage, and cloud-detail noise use the selected dimension. The existing experimental terrain option changes terrain-detail noise to the selected dimension while the base geography remains 3D.

The layers feed different parts of the render: base geography and terrain detail define elevation and surface materials; microtexture affects surface shading; temperature and humidity affect material shading; cloud and cloud-detail fields feed the cloud shells. At 16D, the Simplex raw slice is mostly exact zero while Planet mode retains the 3D base terrain. Its sampled 16D cloud noise was 98.9% exact zero in this deterministic run, so the card now identifies sparse 16D cloud noise specifically instead of suggesting the whole planet was generated at 16D. FGN retained a supported 16D cloud field. Perlin's 16D planet workload was paused; its card explicitly identified the retained previous 4D view and showed no current timing.

Planet sampler timing remains the sum of the synchronous noise calls used to generate the frame. The card labels mixed input dimensions, and Technical details lists each layer's input dimension plus sampler milliseconds and point-call counts grouped by dimension. Repeated octave calls are included. Total generation still measures the existing frame pipeline and includes all its 3D and selected-dimension layers; it excludes the separate cloud-noise diagnostic probe, cooperative waits, progress dispatch, and rendering. The generation and rendering algorithms were not changed.

Verification covered all three algorithms at 8D: each generated 3D geography/terrain plus 8D environmental layers, and its displayed sampler time matched the sum of the per-layer measurements. At 16D, the assertions verified the same layer map for Simplex and FGN and the existing Perlin workload pause. Unit coverage also verifies the experimental terrain-detail dimension override. Chromium 158.0.8127.109 passed all 11 production browser journeys; Firefox and WebKit could not be rerun because their Playwright browser executables are absent in this environment.

- [16D Planet comparison: retained 3D Perlin view, sparse Simplex cloud noise, and current FGN](screenshots/v0.3/after/planet-16d-layer-mix.png)
- [Layer dimensions and per-dimension timing record](benchmarks/v0.3-browser-results.json)
