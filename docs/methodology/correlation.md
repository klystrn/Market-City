# Correlation mode — statistical geometry

Engine: `src/quant/correlation.ts` · Notebook: `notebooks/04_correlation.ipynb`

## Research question
Can statistical similarity reveal market relationships that industry
classifications overlook?

## Theory
**Correlation distance.** For standardised return series *zᵢ* of length T,
`‖zᵢ − zⱼ‖² ∝ 2(1 − ρᵢⱼ)`, so `dᵢⱼ = √(2(1 − ρᵢⱼ))` is a true Euclidean
distance: 0 for identical movement, √2 for uncorrelated, 2 for opposite.

**Classical MDS.** With D⁽²⁾ the element-wise squared distances and
`J = I − 11′/n`, the matrix `B = −½ J D⁽²⁾ J` is the Gram matrix of centred
coordinates. Its two leading eigenpairs give the best 2D coordinates
`X = V₂Λ₂^½`. Coordinates are unique only up to rotation and reflection, so the
engine fixes eigenvector signs for reproducibility and aligns successive
windows with orthogonal Procrustes.

**Distortion.** n points need up to n − 1 dimensions. Two cannot keep every
distance, so the engine reports Kruskal stress-1
`√(Σ(d − d̂)²/Σd²)` and the share of positive eigenvalue mass kept.

**Clusters.** Agglomerative clustering on D by the Lance–Williams recurrence.
Ward (the default) merges the pair that least increases within-cluster
variance. Average linkage is offered for comparison; it tends to chain into
one large cluster when a market-wide factor dominates. Agreement with sector
labels is measured by the adjusted Rand index (1 = same partition, ≈0 =
chance).

## Hand-worked example
Three assets with ρ₁₂ = 0.8, ρ₁₃ = 0.2, ρ₂₃ = 0.5:

- d₁₂ = √(2·0.2) = 0.632, d₁₃ = √(2·0.8) = 1.265, d₂₃ = √(2·0.5) = 1.000.
- The triangle inequality holds (0.632 + 1.000 ≥ 1.265), so three points embed
  exactly in a plane: stress = 0.
- Adding more assets generally breaks exactness; that is why stress is shown.

Adjusted Rand, by hand, for a = [0,0,1,1] and b = [0,0,1,2]: matching pairs
in the contingency table = 1; Σ C(row sums, 2) = 2; Σ C(column sums, 2) = 1;
expected = 2·1/C(4, 2) = 1/3; maximum = (2 + 1)/2 = 1.5.
ARI = (1 − 1/3)/(1.5 − 1/3) = **4/7 ≈ 0.571**.

## What the city shows
Buildings stay on their sector plots and are coloured by cluster. Selecting
one lights its five most correlated companies. The MDS map in the panel is the
spatial transformation. Edges and nearness mean "similar returns in this
window", never a business link or causation.

## Limitations
Correlation is window-dependent and rises in stress. Pearson correlation
captures linear co-movement only. The fixture plants one cross-sector theme
so method recovery can be tested; recovering it is not a market finding.
