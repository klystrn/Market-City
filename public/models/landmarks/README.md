# City landmarks

Generated with Higgsfield so each city's famous buildings read as themselves
rather than as generic boxes. Each started as a reference image
(`gpt_image_2_6`, the landmark as an architectural scale model on plain white,
1 credit). Hyper3D Rodin Gen-2.5 turned it into a mesh (`Gen-2.5-Low`, PBR,
20K triangles, 3 credits each). It was then processed offline by
`scripts/landmark-bake.py`:

- welded and simplified to about 2,500–6,000 triangles
- re-unwrapped with xatlas, with the original texture baked onto the new UVs
  and the gutters dilated so seams do not bleed
- display plinths cut away where Rodin added one (`brooklyn-bridge` 0.1,
  `tower-bridge` 0.06)
- `gltf-transform optimize --compress meshopt --texture-compress webp
  --texture-size 512 --no-simplify` (about 45–140 KB each)

Positions are meshopt-quantised. Do not transform the geometry in place:
`src/three/LandmarkModels.tsx` offsets the mesh to stand it on its base.

| File | City | Mesh job |
|---|---|---|
| empire-state.glb | New York | 9950d773 |
| chrysler.glb | New York | 7aec1a39 |
| one-wtc.glb | New York | 9344561a |
| liberty.glb | New York | 2098e89a |
| brooklyn-bridge.glb | New York | c7edbe21 |
| grand-central.glb | New York | e8711324 |
| yankee.glb | New York | 2e5cc8ef |
| met.glb | New York | dabc1172 |
| wsq-arch.glb | New York | d53fa372 |
| big-ben.glb | London | 635b1e4c |
| tower-bridge.glb | London | 68681caf |
| buckingham.glb | London | 7ca4e239 |
| st-pauls.glb | London | f9e5f414 |
| gherkin.glb | London | 0f56faaf |
| canary-wharf.glb | London | 77a223d9 |
| battersea.glb | London | 5aa60be1 |
| tokyo-tower.glb | Tokyo | 78dee414 |
| tse.glb | Tokyo | b298fc8f |
| tokyo-station.glb | Tokyo | 13909dc1 |
| scramble.glb | Tokyo | 56470d88 |
| toyosu.glb | Tokyo | 4dba0dbe |

Which landmark carries which market reading (index, session, volume, breadth,
earnings, volatility) is set per city in `src/domain/cities/*.ts` and explained
in `src/domain/landmark-signals.ts`. The models are artistic miniatures,
generated content used under the Higgsfield plan's terms.
