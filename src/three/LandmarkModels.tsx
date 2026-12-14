import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { CityLandmark } from "@/domain/cities/types";
import { performanceColor } from "@/domain/city";
import {
  beaconPeriod,
  earningsDue,
  type MarketSignals,
} from "@/domain/landmark-signals";
// The recognisable buildings of each city, as generated models.
//
// Each started as a Higgsfield reference image of an architectural scale model
// (gpt_image_2_6), was turned into a mesh by Hyper3D Rodin Gen-2.5, and was
// then re-baked offline to about five thousand triangles with a single 512px
// texture (see public/models/landmarks/README.md). A model replaces the
// simplified massing once it has loaded; until then, or if it fails, the
// massing stays. Each model is scaled to fit the space its landmark already
// reserves — its footprint and its height, whichever is reached first — so the
// layout around it is unchanged.
//
// On top of a model sit the small lit parts that carry its market reading
// (domain/landmark-signals): a crown band for the index, a lantern for the
// trading session, floodlights for earnings, a beacon for volatility. Those
// are the only parts that change; the model itself encodes nothing.
const GROUND = 1.1;
type Loaded = { geometry: THREE.BufferGeometry; material: THREE.Material };
const cache = new Map<string, Promise<Loaded>>();
let loader: GLTFLoader | null = null;
function load(file: string): Promise<Loaded> {
  let p = cache.get(file);
  if (!p) {
    loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
    p = loader
      .loadAsync(`${base}/models/landmarks/${file}.glb`)
      .then((gltf) => {
        let found: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!found && o instanceof THREE.Mesh) found = o;
        });
        if (!found) throw new Error(`No mesh in ${file}`);
        const mesh = found as THREE.Mesh;
        const source = mesh.material as THREE.MeshStandardMaterial;
        const map = source.map;
        if (map) {
          map.colorSpace = THREE.SRGBColorSpace;
          map.anisotropy = 4;
        }
        // Matte paint, like the rest of the city; the source PBR channels are
        // dropped, so every model answers the same sun the same way.
        const material = new THREE.MeshStandardMaterial({
          map,
          roughness: 0.82,
          metalness: 0,
        });
        source.dispose();
        if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
        // The bakes are centred on their middle; the mesh is stood on its
        // base where it is placed (see `base`). The geometry itself is left
        // alone: its positions are quantized to normalised integers, and
        // shifting them in place would clamp everything past the old bounds.
        mesh.geometry.computeBoundingBox();
        return { geometry: mesh.geometry, material };
      });
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return p;
}
/** Where a model's signal parts sit, as fractions of its fitted size. */
const ANCHORS: Record<string, { y: number; w: number }> = {
  "empire-state": { y: 0.8, w: 0.24 },
  "canary-wharf": { y: 0.93, w: 0.5 },
  "tokyo-tower": { y: 0.42, w: 0.26 },
  "big-ben": { y: 0.66, w: 0.42 },
  "grand-central": { y: 1, w: 0.18 },
  tse: { y: 1, w: 0.22 },
  "one-wtc": { y: 1, w: 0.1 },
  gherkin: { y: 1, w: 0.12 },
};
interface Fitted {
  landmark: CityLandmark;
  loaded: Loaded;
  scale: number;
  /** Fitted size in scene units: across, up, deep. */
  size: THREE.Vector3;
}
function fit(l: CityLandmark, loaded: Loaded): Fitted {
  const box = loaded.geometry.boundingBox!;
  const raw = box.getSize(new THREE.Vector3());
  const footprint =
    l.width && l.depth ? Math.min(l.width, l.depth) : l.radius * 2.3;
  const height = l.height ?? l.radius * 2;
  const scale = Math.min(height / raw.y, footprint / Math.max(raw.x, raw.z));
  return { landmark: l, loaded, scale, size: raw.multiplyScalar(scale) };
}
/** Offset that stands a fitted model on the ground, centred on its landmark. */
function base({ loaded, scale }: Fitted): [number, number, number] {
  const { min, max } = loaded.geometry.boundingBox!;
  return [
    (-(min.x + max.x) / 2) * scale,
    -min.y * scale,
    (-(min.z + max.z) / 2) * scale,
  ];
}
const glow = (color: string, intensity: number) =>
  new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.4,
    toneMapped: false,
  });
const box = new THREE.BoxGeometry(1, 1, 1);
const ball = new THREE.SphereGeometry(0.5, 12, 8);
function Signal({
  item,
  signals,
  night,
  animate,
}: {
  item: Fitted;
  signals: MarketSignals;
  night: boolean;
  animate: boolean;
}) {
  const { landmark: l, size } = item;
  const anchor = ANCHORS[l.model!.file] ?? { y: 1, w: 0.2 };
  const across = Math.max(size.x, size.z);
  const y = size.y * anchor.y;
  const beacon = useRef<THREE.Mesh>(null);
  const role = l.role;
  const material = useMemo(() => {
    if (role === "index")
      return glow(
        performanceColor(signals.indexChange),
        0.6 +
          Math.min(Math.abs(signals.indexChange) / 3, 1) * (night ? 2.2 : 0.9),
      );
    if (role === "session") {
      const s = signals.session;
      return s === "regular"
        ? glow("#ffe6a6", night ? 2.4 : 1.1)
        : s === "closed"
          ? new THREE.MeshStandardMaterial({ color: "#59605e", roughness: 0.6 })
          : glow("#e0a55a", night ? 1.2 : 0.5);
    }
    if (role === "volatility") return glow("#ff5b4a", 2);
    return null;
  }, [role, signals.indexChange, signals.session, night]);
  const period = beaconPeriod(signals.vix);
  useFrame(({ clock }) => {
    if (!beacon.current) return;
    const phase = animate ? (clock.elapsedTime % period) / period : 0.1;
    beacon.current.visible = phase < 0.22;
  });
  useEffect(() => () => material?.dispose(), [material]);
  if (role === "index" || role === "session") {
    const w = across * anchor.w;
    // Big Ben's four clock faces; elsewhere a lit band or roof lantern.
    if (l.model!.file === "big-ben")
      return (
        <group position={[0, y, 0]}>
          {[0, 1, 2, 3].map((i) => (
            <mesh
              key={i}
              geometry={box}
              material={material!}
              rotation={[0, (i * Math.PI) / 2, 0]}
              position={[
                Math.sin((i * Math.PI) / 2) * (size.x * 0.21),
                0,
                Math.cos((i * Math.PI) / 2) * (size.z * 0.21),
              ]}
              scale={[w * 0.5, w * 0.5, 0.08]}
            />
          ))}
        </group>
      );
    return (
      <mesh
        geometry={box}
        material={material!}
        position={[0, y, 0]}
        scale={[w * 1.04, Math.max(0.35, size.y * 0.035), w * 1.04]}
      />
    );
  }
  if (role === "volatility")
    return (
      <mesh
        ref={beacon}
        geometry={ball}
        material={material!}
        position={[0, size.y + 0.3, 0]}
        scale={0.9}
      />
    );
  if (role === "earnings") {
    const on = earningsDue(l, signals) > 0;
    const mast = size.y * 1.5;
    return (
      <group>
        {[
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ].map(([sx, sz], i) => (
          <group key={i} position={[sx * size.x * 0.46, 0, sz * size.z * 0.46]}>
            <mesh
              geometry={box}
              position={[0, mast / 2, 0]}
              scale={[0.25, mast, 0.25]}
            >
              <meshStandardMaterial color="#c9cfd2" />
            </mesh>
            <mesh
              geometry={box}
              position={[0, mast, 0]}
              scale={[1.4, 0.7, 0.4]}
            >
              {on ? (
                <meshStandardMaterial
                  color="#fff7dc"
                  emissive="#fff3c8"
                  emissiveIntensity={night ? 3 : 1.4}
                  toneMapped={false}
                />
              ) : (
                <meshStandardMaterial color="#6e7578" />
              )}
            </mesh>
          </group>
        ))}
      </group>
    );
  }
  return null;
}
export default function LandmarkModels({
  landmarks,
  signals,
  night,
  animate,
  onReady,
}: {
  landmarks: CityLandmark[];
  signals: MarketSignals;
  night: boolean;
  animate: boolean;
  /** Ids now drawn by a model, so the simplified massing can step aside. */
  onReady: (ids: Set<string>) => void;
}) {
  const [fitted, setFitted] = useState<Fitted[]>([]);
  const modelled = useMemo(
    () => landmarks.filter((l) => l.model && !l.ticker),
    [landmarks],
  );
  useEffect(() => {
    let live = true;
    void Promise.allSettled(
      modelled.map((l) => load(l.model!.file).then((m) => fit(l, m))),
    ).then((results) => {
      if (!live) return;
      const ok = results
        .filter(
          (r): r is PromiseFulfilledResult<Fitted> => r.status === "fulfilled",
        )
        .map((r) => r.value);
      setFitted(ok);
      onReady(new Set(ok.map((f) => f.landmark.id)));
    });
    return () => {
      live = false;
    };
  }, [modelled, onReady]);
  return (
    <group>
      {fitted.map((f) => (
        <group
          key={f.landmark.id}
          position={[f.landmark.x, GROUND, f.landmark.z]}
          rotation={[0, f.landmark.model!.rotation ?? 0, 0]}
        >
          <mesh
            geometry={f.loaded.geometry}
            material={f.loaded.material}
            scale={f.scale}
            position={base(f)}
            castShadow
            receiveShadow
          />
          {f.landmark.role && (
            <Signal
              item={f}
              signals={signals}
              night={night}
              animate={animate}
            />
          )}
        </group>
      ))}
    </group>
  );
}
