# Parallel VFX pack — spell impact atlas

This pack was prepared alongside Antigravity's art pass and stays isolated in its own folder. The cutout atlas is now wired into battle impact rendering; the existing per-element sprites remain as a load-failure fallback.

## Primary asset

`spell_impact_atlas_6elements_1k_cutout.png` is a 1536 × 1024 RGBA PNG with a transparent background. It contains a 3-column × 2-row atlas; each cell is 512 × 512 px.

Cell order, left to right:

| Row | 1 | 2 | 3 |
|---|---|---|---|
| Top | Lampo | Braci | Rovo |
| Bottom | Brina | Onda | Cura |

Use source rectangles when drawing the atlas: `sx = column * 512`, `sy = row * 512`, `sw = sh = 512`. These are single-frame impact illustrations; existing code can animate their scale, alpha, rotation, and surrounding particles.

`spell_impact_atlas_source_gradient.png` is the uncut source render retained for reference. Use the `*_cutout.png` asset in game scenes.
