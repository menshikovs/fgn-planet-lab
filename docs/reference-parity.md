# R reference and browser parity

The local R reference was reviewed before porting. Its field generation in `R/fields.R`, welded topology in `R/geometry.R`, state handling in `R/config.R` and `R/timeline.R`, the Three.js viewport and its shaders, preset JSON and the screenshot/animation tools define the baseline. The R package’s gradient wrappers and fBm helper establish the sampler and independent octave seed convention.

| Reference component | Browser contract |
| --- | --- |
| Presets, seed and rank | Bundled Terra, Cryos, Arida, Pelagia, Viridia, Borealis, Vulcan and Alien presets retain the geographic, optical and camera settings. Four climate states share Terra’s seed. Scalar and Quaternion ranks follow the R controls. Octonion Tree stays at rank one. |
| Coordinates | Start with X, Y, Z. The subsequent axes in order are time, temperature, humidity, geological variation, climate cycle, terrain variation, atmosphere, jet, aerosol, solar, ion, secondary moisture, and storm. Two circular coordinates replace the single time coordinate when enabled. This makes a 16D observation 17D. Wind rotates X/Z before cloud evaluation. |
| FGN layering | Independent 64-bit layer seeds use the base seed XOR the layer salt times 1009. Octaves add `0x9e3779b97f4a7c15` modulo 2⁶⁴. Frequencies multiply by lacunarity on the three spatial axes. Octave amplitudes follow persistence raised to the octave index. |
| Continents and mountains | Three-dimensional layered continental and shelf fields feed a bounded continental mask. A gated ridged field produces persistent mountain massifs. Shelf and relief thresholds reproduce the reference islands, basins and coastlines. |
| Fine terrain | Persistent detail uses a five-dimensional slice with geology and terrain controls. The experimental mode evaluates terrain detail along the full environmental observation. Fine grit and baseline geography retain their respective layer seeds. |
| Climate and biome composition | Latitude, altitude, season, FGN temperature and humidity fields, and coastal influence feed the reference temperature and moisture mappings. The nine biome weights reproduce forest, grassland, desert, tundra, ice, coast and rock materials. Ocean coverage is an area-weighted estimate. |
| Ocean, atmosphere and clouds | The original materials set shallow/deep water, animated wave shading, specular and Fresnel response. The atmosphere approximates scattering and day/night lighting. Up to three FGN cloud layers feed the shared shell shaders with soft opacity. |
| Mesh, camera and lighting | Identical index ordering, welded cube-to-sphere projection, winding, per-vertex area, geometry displacement and fixed camera/light input. The original Three.js viewport and five shader modules were reused with browser lifecycle and adaptive rendering changes. |
| Timeline | Real FGN samples are evaluated at playback and scrub positions. Orbit, season, freeze and atmospheric tracks match the reference interpolation. Custom keys interpolate the controls, which are then evaluated by FGN. |
| UI and export | Preset, slider, camera, inspector, diagnostic and export workflows retain the same presentation. Browser replacements handle local file downloads, share URLs, worker-generated equirectangular textures, OBJ and browser video. |

## Separate numerical and visual evidence

- `reference/fixtures/planet-v1.json` contains 12 R cases at mesh subdivision 8 with scene settings, 15 binary64 channels, the continent/base/massif arrays, triangle indices, ocean coverage and per-dimension observation fixtures. Browser comparisons use `1e-12` absolute tolerance, with topology, biome categories and coordinate counts compared exactly.
- `reference/fixtures/golden_v2.json` is the historical native fixture. Tests run inside an actual browser worker with the same `1e-12` tolerance. The SHA-256 is `d27cad5d0f7b3ed6162fc373fed0c32ad80093ca4e84b92f9b71e6dcdfccb426`.
- `reference/fixtures/visual-cases.json` fixes the configuration, camera, lighting, mesh subdivision 112 and image resolution. `reference/screenshots/` contains the original R renderings. The browser outputs in `screenshots/` were inspected and compared using normalized image RMSE. The visual threshold is 0.02 and allows GPU or browser rasterization differences. The observed maximum was 0.000105059.
- The worker transfers the generated channels as float32 only at the rendering boundary. The R fixture and golden checks compare the binary64 calculations independently of the screenshot checks.
- Share URLs preserve schema version 1 plus camera orientation, target and display state. Imported flat JSON accepts the R settings and exported flat JSON carries compatible settings. Browser-only additions are optional.

Cloud shells, scattering and waves preserve the reference’s visual approximations. The comparison covers the bundled fixtures and tested renderer configuration. Real-time interaction, recorder behavior and GPU output can differ by platform.
