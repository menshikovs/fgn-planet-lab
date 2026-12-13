# FGN Planet Lab v0.3.0 release checklist

- [x] Keep the public first visit concise and show three algorithms, shared planet settings, live computation, dimension selection, and benchmark access immediately.
- [x] Verify dimension-dependent controls, Planet and Raw noise modes, keyboard/touch targets, reduced-motion styling, and mobile emulation without horizontal overflow.
- [x] Keep the original FGN 0.1.0 dependency, noise algorithms, historical fixtures, and numerical tolerances unchanged.
- [x] Distinguish Simplex exact-zero outputs from geometric support and identify the tested skew-simplex formulation and diagnostic sample source.
- [x] Report raw variance, applied gain, after-gain variance, and common raw color range; document the reused 6D gain above 6D.
- [x] Run production typecheck/build, 11 unit tests, 11 browser journeys, 820 historical point cases, gradient checks, R fixtures, and 12 cache sequences.
- [x] Verify adaptive benchmark artifacts: 330 timed trials and 65 ordinary Scalar cache windows reached the 60 ms timing target; recorded sample and repetition counts are retained.
- [x] Smoke-test Planet and Raw noise in Chromium, Firefox, and WebKit; capture matched desktop and mobile before/after screenshots and updated v0.3 views.
- [x] Update README, methodology, final report, and benchmark CSV/results artifacts.
- [x] Confirm no public deployment was performed and the published FGN core was not modified.

Physical mobile devices and a human usability study remain untested. All performance results are device- and workload-specific.

## Performance presentation refinement

- [x] Display live noise computation, total generation, and zero-valued sample share with an aligned thin indicator.
- [x] Use current displayed raw-slice/cloud-layer samples; preserve the distinction between zero outputs and contributing vertices.
- [x] Separate sampler-call time from the defined generation pipeline and exclude cooperative wait and progress-message dispatch time.
- [x] Document normalization calibration, preparation work, probes, worker delivery, canvas/GPU work, and timing limits in Technical details.
- [x] Apply the required distinct graph colors, line patterns, markers, legend keys, toggle colors, and value/sample tooltips without shifting data.
- [x] Clarify that Perlin and Simplex use fresh evaluations while FGN includes fresh and cached updates.
- [x] Capture and inspect 3D, 5D, 8D, 10D, 16D, both timing graphs, and mobile graph layout.
- [x] Run `npm test`: typecheck, production build, 11 unit tests, 11 browser journeys, 820 historical FGN point cases, gradients, R fixtures, and 12 cache sequences passed.
- [x] Preserve numerical tolerances, benchmark methodology, CSV exports, normalization implementation, algorithms, and FGN core.
- [x] Confirm no public deployment was performed.

## Planet-mode dimensionality audit

- [x] Identify the input dimension and rendered role of geography, terrain detail, microtexture, temperature, humidity, cloud, and cloud-detail layers.
- [x] Preserve the 3D base geography; disclose that environmental layers use the selected dimension and that experimental terrain detail is an existing exception.
- [x] Label mixed-dimensional Planet noise timings and show per-layer sampler time and point calls by coordinate dimension.
- [x] Replace the generic Planet Simplex warning with a field-specific cloud-noise explanation tied to the sampled planet vertices.
- [x] Verify all three algorithms at 8D and the 16D Simplex/FGN fields plus the existing Perlin workload pause in Chromium.
- [x] Verify per-dimension sampler totals and the experimental terrain-detail dimension in unit coverage.
- [x] Capture and inspect the 16D Planet layer comparison screenshot.

Chromium passed all 11 production journeys. Playwright Firefox and WebKit executables were unavailable for this run.
