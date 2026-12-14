import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import type { Point } from "@/domain/geography";
import { useSurface, type SurfaceName } from "./surface";
export type Part = {
  position: [number, number, number];
  scale: [number, number, number];
  rotation?: number;
  color?: string;
};
export const box = new THREE.BoxGeometry(1, 1, 1);
/* Render order for the big ground, land and water surfaces: drawn after
   every other opaque object, so the depth test discards the pixels that
   buildings and streets already cover instead of shading them twice. Only
   opaque draw order changes; the picture is identical. */
export const GROUND_LAST = 10;
export const treeGeometry = new THREE.IcosahedronGeometry(1, 1);
export const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
export function Boxes({
  parts,
  color = "#ffffff",
  geometry = box,
  glow = 0,
  glowColor,
  surface = null,
}: {
  parts: Part[];
  color?: string;
  geometry?: THREE.BufferGeometry;
  /**
   * How much the instances light themselves. Three multiplies instance colour
   * into diffuse only — emissive is a single material uniform — so a glowing
   * batch takes one shared `glowColor` rather than per-instance tints. Batch
   * things that glow differently separately.
   */
  glow?: number;
  glowColor?: string;
  /** A Higgsfield surface plate (see ./surface). */
  surface?: SurfaceName | null;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const { invalidate } = useThree();
  const surfaceProps = useSurface(surface);
  useEffect(() => {
    if (!mesh.current) return;
    const object = new THREE.Object3D(),
      tint = new THREE.Color();
    parts.forEach((p, i) => {
      object.position.set(...p.position);
      object.scale.set(...p.scale);
      object.rotation.set(0, p.rotation ?? 0, 0);
      object.updateMatrix();
      mesh.current!.setMatrixAt(i, object.matrix);
      mesh.current!.setColorAt(i, tint.set(p.color ?? color));
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor)
      mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
    invalidate();
  }, [parts, color, invalidate]);
  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, parts.length]}>
      <meshStandardMaterial
        {...surfaceProps}
        roughness={0.86}
        emissive={glow > 0 ? (glowColor ?? color) : "#000000"}
        emissiveIntensity={glow}
      />
    </instancedMesh>
  );
}
export function landGeometry(points: Point[], depth: number) {
  const shape = new THREE.Shape();
  points.forEach(([x, z], i) =>
    i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z),
  );
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    steps: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}
export function segment(
  a: Point,
  b: Point,
  width: number,
  height: number,
  y: number,
): Part {
  return {
    position: [(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2],
    scale: [width, height, Math.hypot(b[0] - a[0], b[1] - a[1])],
    rotation: Math.atan2(b[0] - a[0], b[1] - a[1]),
  };
}

/* Kerbs and solid edge lines either side of a carriageway segment. */
export function roadEdges(
  a: Point,
  b: Point,
  width: number,
  elevation: number,
  kerbs: Part[],
  edges: Part[],
) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 0.5) return;
  const nx = (b[1] - a[1]) / length,
    nz = -(b[0] - a[0]) / length;
  for (const side of [-1, 1]) {
    const k = (width / 2 + 0.06) * side,
      e = (width / 2 - 0.24) * side;
    kerbs.push(
      segment(
        [a[0] + nx * k, a[1] + nz * k],
        [b[0] + nx * k, b[1] + nz * k],
        0.14,
        0.1,
        elevation + 0.06,
      ),
    );
    edges.push(
      segment(
        [a[0] + nx * e, a[1] + nz * e],
        [b[0] + nx * e, b[1] + nz * e],
        0.07,
        0.016,
        elevation + 0.067,
      ),
    );
  }
}

/* A zebra crossing across the carriageway, `back` units from point `p`
   along the segment towards `toward`. */
export function zebra(
  p: Point,
  toward: Point,
  width: number,
  elevation: number,
  back: number,
  out: Part[],
) {
  const length = Math.hypot(toward[0] - p[0], toward[1] - p[1]);
  if (length < back * 2.5) return;
  const ux = (toward[0] - p[0]) / length,
    uz = (toward[1] - p[1]) / length;
  const cx = p[0] + ux * back,
    cz = p[1] + uz * back;
  const stripes = Math.max(3, Math.floor((width - 0.5) / 0.5));
  for (let s = 0; s < stripes; s++) {
    const o = (s - (stripes - 1) / 2) * 0.5;
    out.push({
      position: [cx - uz * o, elevation + 0.068, cz + ux * o],
      scale: [0.24, 0.018, 1.2],
      rotation: Math.atan2(ux, uz),
    });
  }
}
