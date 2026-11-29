# ADR 0003 — Small SVG charts instead of Plotly

Status: accepted (2026-11-29)

The modes need line, scatter, histogram, fan and heatmap forms. Plotly would
add roughly a megabyte to a static bundle that already carries three.js.
`src/components/analysis/charts.tsx` implements those forms in about 400 lines
of SVG, with hover readouts, legends, units on both axes, light/dark tokens
(`--viz-*`), and a Table view in every mode for the same numbers. Colours follow
a validated reference palette: categorical slots in fixed order, a blue
sequential ramp for magnitudes, and a blue↔red diverging scale with a grey
midpoint for correlation. Clusters also carry a marker shape and number, so
identity never depends on colour alone.

Revisit if 3D surfaces are needed (Options mode), where a dedicated library or
three.js itself may be the better tool.
