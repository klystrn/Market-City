# Traffic vehicles

Generated with Higgsfield for street traffic in the city. Each started as a
reference image (`gpt_image_2_6`, plain white body with no badges, logos or
plates), was turned into a mesh with Hyper3D Rodin Gen-2.5 (High tier, PBR,
20K triangles, 12.5 credits each), and was then processed offline for
instancing:

- base-colour texture baked into vertex colours, with UVs and texture dropped
- seams welded and simplified to about 1,400 triangles
- oriented with the bonnet towards +x, length normalised to 1, wheels on y = 0
- meshopt compressed (about 9 KB each)

| File | Reference image | Mesh job |
|---|---|---|
| sedan.glb | 65ec35fa | 8782155e |
| suv.glb | da84d897 | 7f8d6b77 |
| van.glb | 62a48a47 | 863224e4 |

The white body is tinted per instance from the fabric's car palette
(`src/three/palette-fabric.ts`), which is kept clear of the performance
greens and reds. Generic vehicles with no brand marks; generated content used
under the Higgsfield plan's terms.

Rendering lives in `src/three/Vehicles.tsx`.
