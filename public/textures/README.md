# City surface textures

These are AI-generated with Higgsfield (`gpt_image_2_6`) as flat, seamless
material plates. Each plate was processed offline:
- low-frequency lighting divided out, so it tiles without seams
- desaturated, so building colour stays purely data-driven (green/red = performance)

The night plate has a threshold so only lit windows remain.

| File | Job | Used on |
|---|---|---|
| facade-glass.webp | 6c7d2c7c | glazed towers (`towerGlass`, `taperGlass`) |
| facade-glass-night.webp | 94a72dc1 | the same towers, as emission after the close |
| facade-concrete.webp | 778642eb | oval drum towers |
| roof.webp | 7142f816 | roofs and canopies |
| asphalt.webp | 1ecfa597 | road surfaces |
| water.webp | bfb44580 | rivers and harbour |
| facade-panel.webp | 0768a0d7 | block-building walls (panel joints, no windows) |
| grass.webp | 63a08b25 | park lawns |
| snow.webp | 34eb1097 | winter ground (packed snow, drifts and tyre tracks) |

`roof.webp` is also used, at low contrast, as pavement grain on land and sidewalks.

Mapping lives in `src/three/surface.ts`. Plates are projected triplanar in
each instance's scaled space, and each is divided by its mean brightness so a
building's average colour is unchanged.
