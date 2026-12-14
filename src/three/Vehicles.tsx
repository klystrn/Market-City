import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { CityDefinition } from "@/domain/cities/types";
import type { Company, Plot } from "@/domain/types";
import { FABRIC_COLORS } from "./palette-fabric";

/*
 * Street traffic: Higgsfield-generated vehicles (see public/models/cars),
 * reduced to ~1.4K triangles with the texture baked into vertex colours, so
 * one instanced draw per model carries every car of that type. Volume on a
 * street follows the relative volume of the lots it serves, as before.
 *
 * Cars move, and the sun's shadow map is cached, so they neither cast nor
 * receive shadows. After the close, or in rain, they run with lights:
 * headlamps and tail-lamps bright enough to bloom, and a faint pool of
 * light on the road ahead.
 */

const MODELS = [
  { file: "sedan", length: 0.95 },
  { file: "suv", length: 0.98 },
  { file: "van", length: 1.25 },
] as const;
// Mostly cars, some SUVs, the odd van.
const MIX = [0, 0, 1, 0, 2, 1, 0];

let loading: Promise<THREE.BufferGeometry[]> | null = null;
function loadModels() {
  if (!loading) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
    loading = Promise.all(
      MODELS.map(
        (m) =>
          new Promise<THREE.BufferGeometry>((resolve, reject) =>
            loader.load(
              `${base}/models/cars/${m.file}.glb`,
              (gltf) => {
                let geometry: THREE.BufferGeometry | null = null;
                gltf.scene.traverse((o) => {
                  if (!geometry && o instanceof THREE.Mesh)
                    geometry = o.geometry as THREE.BufferGeometry;
                });
                if (geometry) resolve(geometry);
                else reject(new Error(`No mesh in ${m.file}`));
              },
              undefined,
              reject,
            ),
          ),
      ),
    );
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

const lampGeometry = new THREE.BoxGeometry(1, 1, 1);
const poolGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const poolTexture = (() => {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

export default function Vehicles({
  city,
  plots,
  companies,
  enabled,
  lights,
}: {
  city: CityDefinition;
  plots: Plot[];
  companies: Company[];
  enabled: boolean;
  /** Headlamps on: after the close, or in rain. */
  lights: boolean;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const [geometries, setGeometries] = useState<THREE.BufferGeometry[] | null>(
    null,
  );
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadModels()
      .then((g) => live && setGeometries(g))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const heads = useRef<THREE.InstancedMesh>(null);
  const tails = useRef<THREE.InstancedMesh>(null);
  const pools = useRef<THREE.InstancedMesh>(null);
  const elapsed = useRef(0);
  const vehicles = useMemo(() => {
    // Every carriageway segment the city draws, as a straight run a vehicle
    // can travel. Bridges ride higher, matching the deck the terrain renders.
    const runs = city.roads(plots).flatMap((road) =>
      road.points.slice(1).map((b, i) => {
        const a = road.points[i];
        return {
          a,
          b,
          length: Math.hypot(b[0] - a[0], b[1] - a[1]),
          angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
          y: road.bridge ? 1.32 : 1.14,
        };
      }),
    );
    if (!runs.length) return [];
    return plots
      .flatMap((p, i) =>
        Array.from(
          { length: Math.min(3, Math.ceil(companies[i]?.relativeVolume ?? 1)) },
          (_, j) => {
            // The nearest run, so traffic gathers on the streets that serve
            // the busiest lots instead of spreading evenly over the network.
            let run = runs[0],
              best = Infinity;
            for (const candidate of runs) {
              const mx = (candidate.a[0] + candidate.b[0]) / 2,
                mz = (candidate.a[1] + candidate.b[1]) / 2;
              const d = Math.hypot(p.x - mx, p.z - mz);
              if (d < best) {
                best = d;
                run = candidate;
              }
            }
            return {
              run,
              offset: j * 2.4 + i,
              speed: 0.8 + (companies[i]?.relativeVolume ?? 1) * 0.5,
            };
          },
        ),
      )
      .slice(0, 240)
      .map((v, i) => ({ ...v, model: MIX[i % MIX.length] }));
  }, [city, plots, companies]);
  const byModel = useMemo(
    () =>
      MODELS.map((_, m) =>
        vehicles.flatMap((v, i) => (v.model === m ? [i] : [])),
      ),
    [vehicles],
  );
  // Paint: the fabric's car colours, chosen per vehicle and fixed.
  useEffect(() => {
    if (!geometries) return;
    const c = new THREE.Color();
    byModel.forEach((list, m) => {
      const mesh = meshes.current[m];
      if (!mesh) return;
      list.forEach((v, k) => {
        c.set(FABRIC_COLORS.cars[(v * 5 + 3) % FABRIC_COLORS.cars.length]);
        mesh.setColorAt(k, c);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    invalidate();
  }, [geometries, byModel, invalidate]);
  const object = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, delta) => {
    if (!enabled || !geometries) return;
    elapsed.current += Math.min(delta, 0.1);
    const slot = MODELS.map(() => 0);
    vehicles.forEach(({ run, offset, speed, model }, i) => {
      const t = ((elapsed.current * speed + offset) % run.length) / run.length;
      const forward = i % 2 === 0;
      const along = forward ? t : 1 - t;
      // Drive on the right: each direction keeps to its own half.
      const lane = forward ? 0.42 : -0.42;
      const x =
        run.a[0] + (run.b[0] - run.a[0]) * along - Math.sin(run.angle) * lane;
      const z =
        run.a[1] + (run.b[1] - run.a[1]) * along + Math.cos(run.angle) * lane;
      const heading = forward ? run.angle : run.angle + Math.PI;
      const length = MODELS[model].length;
      object.position.set(x, run.y, z);
      object.rotation.set(0, -heading, 0);
      object.scale.setScalar(length);
      object.updateMatrix();
      const k = slot[model]++;
      meshes.current[model]?.setMatrixAt(k, object.matrix);
      if (lights) {
        const fx = Math.cos(heading),
          fz = Math.sin(heading);
        const half = length / 2;
        object.scale.set(0.035, 0.05, length * 0.36);
        object.position.set(
          x + fx * (half + 0.005),
          run.y + 0.16 * length,
          z + fz * (half + 0.005),
        );
        object.updateMatrix();
        heads.current?.setMatrixAt(i, object.matrix);
        object.position.set(
          x - fx * (half + 0.005),
          run.y + 0.19 * length,
          z - fz * (half + 0.005),
        );
        object.updateMatrix();
        tails.current?.setMatrixAt(i, object.matrix);
        object.scale.set(1.5, 1, 0.75);
        object.position.set(
          x + fx * (half + 0.8),
          run.y + 0.02,
          z + fz * (half + 0.8),
        );
        object.updateMatrix();
        pools.current?.setMatrixAt(i, object.matrix);
      }
    });
    meshes.current.forEach((m) => m && (m.instanceMatrix.needsUpdate = true));
    for (const m of [heads, tails, pools])
      if (m.current) m.current.instanceMatrix.needsUpdate = true;
    invalidate();
  });
  if (!enabled || !geometries) return null;
  return (
    <group userData={{ noShadow: true }}>
      {MODELS.map((m, i) => (
        <instancedMesh
          key={m.file}
          ref={(el) => {
            meshes.current[i] = el;
          }}
          args={[geometries[i], undefined, byModel[i].length]}
          frustumCulled={false}
          userData={{ noShadow: true }}
          raycast={() => null}
        >
          <meshStandardMaterial
            vertexColors
            roughness={0.38}
            metalness={0.25}
            envMapIntensity={1.2}
          />
        </instancedMesh>
      ))}
      {lights && (
        <>
          <instancedMesh
            ref={heads}
            args={[lampGeometry, undefined, vehicles.length]}
            frustumCulled={false}
            userData={{ noShadow: true }}
            raycast={() => null}
          >
            <meshBasicMaterial color={[4, 3.6, 2.8]} toneMapped={false} />
          </instancedMesh>
          <instancedMesh
            ref={tails}
            args={[lampGeometry, undefined, vehicles.length]}
            frustumCulled={false}
            userData={{ noShadow: true }}
            raycast={() => null}
          >
            <meshBasicMaterial color={[3.2, 0.25, 0.2]} toneMapped={false} />
          </instancedMesh>
          <instancedMesh
            ref={pools}
            args={[poolGeometry, undefined, vehicles.length]}
            frustumCulled={false}
            userData={{ noShadow: true }}
            raycast={() => null}
          >
            <meshBasicMaterial
              color="#ffe2b0"
              map={poolTexture}
              transparent
              opacity={0.22}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </instancedMesh>
        </>
      )}
    </group>
  );
}
