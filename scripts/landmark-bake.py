"""Re-bake a textured Rodin GLB to a light landmark model.

  python scripts/landmark-bake.py src.glb dst.glb target_faces [tex_size] [cut]

Needs numpy, trimesh, fast_simplification, xatlas and Pillow.

Welds and simplifies the mesh (fast_simplification), unwraps fresh UVs with
xatlas, then bakes the original base-colour texture onto the new atlas by
looking up, for every texel, the nearest point on the original surface and
sampling the original texture there. Output is Y-up, centred in x/z, base on
y = 0, in the source units.
"""
import sys, numpy as np, trimesh, fast_simplification, xatlas
from PIL import Image, ImageFilter

src, dst, target = sys.argv[1], sys.argv[2], int(sys.argv[3])
size = int(sys.argv[4]) if len(sys.argv) > 4 else 512
# Fraction of the height to cut away at the bottom: drops a display plinth.
cut = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0

scene = trimesh.load(src)
orig = scene.to_geometry() if hasattr(scene, 'to_geometry') else scene
tex = orig.visual.material.baseColorTexture
if tex is None:
    tex = orig.visual.material.image
img = np.asarray(tex.convert('RGB'), dtype=np.float32)
H, W = img.shape[:2]
ouv = np.asarray(orig.visual.uv, dtype=np.float64)

V = np.asarray(orig.vertices, dtype=np.float64)
F = np.asarray(orig.faces)
key = np.round(V / 1e-5).astype(np.int64)
_, idx, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
inv = inv.reshape(-1)
Vm, Fm = V[idx], inv[F]
keep = (Fm[:, 0] != Fm[:, 1]) & (Fm[:, 1] != Fm[:, 2]) & (Fm[:, 0] != Fm[:, 2])
Fm = Fm[keep]
if cut > 0:
    y0, y1 = Vm[:, 1].min(), Vm[:, 1].max()
    level = y0 + (y1 - y0) * cut
    Fm = Fm[Vm[Fm][:, :, 1].max(1) > level]
ratio = max(0.0, 1 - target / len(Fm))
Vs, Fs = fast_simplification.simplify(
    Vm.astype(np.float32), Fm.astype(np.int32), target_reduction=ratio
)
Vs = Vs.astype(np.float64)

vmap, Fa, UVa = xatlas.parametrize(Vs, Fs)
Va = Vs[vmap]

# Rasterise every atlas triangle into texel centres -> 3D points.
pts, pix = [], []
uvp = UVa * size
for tri in Fa:
    a, b, c = uvp[tri]
    lo = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1
    hi = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
    lo = np.clip(lo, 0, size - 1); hi = np.clip(hi, 0, size - 1)
    xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
    P = np.stack([xs.ravel() + 0.5, ys.ravel() + 0.5], 1)
    v0, v1 = b - a, c - a
    d = v0[0] * v1[1] - v1[0] * v0[1]
    if abs(d) < 1e-12:
        continue
    q = P - a
    l1 = (q[:, 0] * v1[1] - v1[0] * q[:, 1]) / d
    l2 = (v0[0] * q[:, 1] - q[:, 0] * v0[1]) / d
    l0 = 1 - l1 - l2
    # Slightly generous, so texels on the edge are covered (conservative raster).
    m = (l0 > -0.02) & (l1 > -0.02) & (l2 > -0.02)
    if not m.any():
        continue
    w = np.stack([l0[m], l1[m], l2[m]], 1)
    w = np.clip(w, 0, None); w /= w.sum(1, keepdims=True)
    pts.append(w @ Va[tri])
    pix.append(P[m].astype(int))
pts = np.concatenate(pts); pix = np.concatenate(pix)

closest, _, tri_id = trimesh.proximity.closest_point(orig, pts)
tris = orig.triangles[tri_id]
bary = trimesh.triangles.points_to_barycentric(tris, closest)
bary = np.clip(bary, 0, None); bary /= np.maximum(bary.sum(1, keepdims=True), 1e-9)
cuv = np.einsum('ij,ijk->ik', bary, ouv[orig.faces[tri_id]])
px = np.clip((cuv[:, 0] % 1) * (W - 1), 0, W - 1).astype(int)
py = np.clip((1 - cuv[:, 1] % 1) * (H - 1), 0, H - 1).astype(int)
col = img[py, px]

out = np.zeros((size, size, 3), np.float32)
acc = np.zeros((size, size), np.float32)
np.add.at(out, (size - 1 - pix[:, 1], pix[:, 0]), col)
np.add.at(acc, (size - 1 - pix[:, 1], pix[:, 0]), 1)
filled = acc > 0
out[filled] /= acc[filled, None]
# Dilate into the gutters so mip-maps and filtering never pull in black.
o = out.copy(); f = filled.copy()
for _ in range(8):
    shifted = np.zeros_like(o); cnt = np.zeros(f.shape, np.float32)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        so = np.roll(np.roll(o, dy, 0), dx, 1); sf = np.roll(np.roll(f, dy, 0), dx, 1)
        shifted += so * sf[..., None]; cnt += sf
    grow = (~f) & (cnt > 0)
    o[grow] = shifted[grow] / cnt[grow, None]; f = f | grow
o[~f] = o[f].mean(0)
atlas = Image.fromarray(np.clip(o, 0, 255).astype(np.uint8))

# Centre in x/z, base on y = 0.
lo, hi = Va.min(0), Va.max(0)
base = lo[1]
if cut > 0:
    # Rest on the cut line, not on whatever sank below it.
    base = np.percentile(Va[:, 1], 2)
Va = Va - np.array([(lo[0] + hi[0]) / 2, base, (lo[2] + hi[2]) / 2])
mesh = trimesh.Trimesh(Va, Fa, process=False)
mat = trimesh.visual.material.PBRMaterial(baseColorTexture=atlas, metallicFactor=0.0, roughnessFactor=0.85)
mesh.visual = trimesh.visual.TextureVisuals(uv=UVa, material=mat)
_ = mesh.vertex_normals
mesh.export(dst, include_normals=True)
print(dst, len(Fa), 'faces', len(Va), 'verts', 'size', (Va.max(0) - Va.min(0)).round(3))
