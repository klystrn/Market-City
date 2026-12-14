import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { CityDefinition } from "@/domain/cities/types";
import type { Point } from "@/domain/geography";
import { riverSpine } from "@/domain/geography";
import type { Plot } from "@/domain/types";
import type { WeatherState } from "@/domain/weather";

/*
 * Ambient life: gulls wheeling over the water, boats working the rivers,
 * steam from rooftop plant in winter. Atmosphere only; none of it encodes
 * market data, so it sits behind its own map toggle and stops whenever the
 * scene is idle, hidden or on reduced motion.
 */

/* A river polygon's centre line: scan across its long axis and take the
   middle of each cross-section. Wide water (a bay, open sea) has no useful
   centre line and is skipped. */
function centreLine(polygon: Point[]): Point[] {
  const xs = polygon.map((p) => p[0]),
    zs = polygon.map((p) => p[1]);
  const spanX = Math.max(...xs) - Math.min(...xs),
    spanZ = Math.max(...zs) - Math.min(...zs);
  const alongX = spanX >= spanZ;
  const lo = alongX ? Math.min(...xs) : Math.min(...zs),
    span = alongX ? spanX : spanZ;
  const line: Point[] = [];
  const samples = Math.max(8, Math.round(span / 6));
  for (let s = 1; s < samples; s++) {
    const v = lo + (span * s) / samples;
    const hits: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i],
        b = polygon[(i + 1) % polygon.length];
      const [a0, a1] = alongX ? a : [a[1], a[0]];
      const [b0, b1] = alongX ? b : [b[1], b[0]];
      if ((a0 <= v && b0 > v) || (b0 <= v && a0 > v))
        hits.push(a1 + ((v - a0) / (b0 - a0)) * (b1 - a1));
    }
    if (hits.length < 2) continue;
    hits.sort((p, q) => p - q);
    const width = hits[1] - hits[0];
    if (width < 2.5 || width > 45) continue;
    const mid = (hits[0] + hits[1]) / 2;
    line.push(alongX ? [v, mid] : [mid, v]);
  }
  return line.length >= 4 ? line : [];
}

function along(path: Point[], lengths: number[], d: number) {
  const total = lengths[lengths.length - 1];
  // Ping-pong between the ends.
  const t = d % (total * 2);
  const u = t > total ? total * 2 - t : t;
  const back = t > total;
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < u) i++;
  const a = path[i - 1],
    b = path[i];
  const f = (u - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1]);
  const heading = Math.atan2(b[1] - a[1], b[0] - a[0]) + (back ? Math.PI : 0);
  return {
    x: a[0] + (b[0] - a[0]) * f,
    z: a[1] + (b[1] - a[1]) * f,
    heading,
  };
}

const hullGeometry = (() => {
  // A pointed hull: a box with its bow pinched.
  const g = new THREE.BoxGeometry(1, 0.32, 0.42, 2, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++)
    if (p.getX(i) > 0.49) p.setZ(i, p.getZ(i) * 0.15);
  g.computeVertexNormals();
  return g;
})();
const cabinGeometry = new THREE.BoxGeometry(0.4, 0.3, 0.32).translate(
  -0.12,
  0.3,
  0,
);
const gullGeometry = (() => {
  // Two swept wings; the tips are at y = 1 so scaling y flaps them.
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [
        0.12, 0, 0, -0.1, 0, 0, -0.15, 1, -1, 0.12, 0, 0, -0.1, 0, 0, -0.15, 1,
        1,
      ],
      3,
    ),
  );
  g.computeVertexNormals();
  return g;
})();

const STEAM_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uPoint;
attribute float aPhase;
varying float vAge;
void main() {
  float age = fract(uTime * 0.12 + aPhase);
  vAge = age;
  vec3 p = position + vec3(age * 1.8, age * 7.0, age * 0.6);
  gl_PointSize = uPoint * (0.5 + age * 1.6);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const STEAM_FRAGMENT = /* glsl */ `
varying float vAge;
uniform vec3 uColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d) * (1.0 - vAge) * smoothstep(0.0, 0.12, vAge);
  gl_FragColor = vec4(uColor, a * 0.45);
}`;

const object = new THREE.Object3D();

export default function AmbientLife({
  city,
  plots,
  winter,
  night,
  weather,
  animate,
}: {
  city: CityDefinition;
  plots: Plot[];
  winter: boolean;
  night: boolean;
  weather: WeatherState;
  animate: boolean;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const dpr = useThree((s) => s.viewport.dpr);
  const time = useRef(0);
  const paths = useMemo(() => {
    const lines = city.bespokeTerrain
      ? [riverSpine.filter(([, z]) => z > -260 && z < 110)]
      : city.water.map(centreLine).filter((l) => l.length);
    return lines.map((path) => {
      const lengths = [0];
      for (let i = 1; i < path.length; i++)
        lengths.push(
          lengths[i - 1] +
            Math.hypot(
              path[i][0] - path[i - 1][0],
              path[i][1] - path[i - 1][1],
            ),
        );
      return { path, lengths };
    });
  }, [city]);
  const waterY = city.bespokeTerrain ? 1.0 : 1.16;
  const boats = useMemo(
    () =>
      paths.flatMap((p, i) =>
        Array.from(
          {
            length: Math.min(
              4,
              Math.max(1, Math.round(p.lengths.at(-1)! / 70)),
            ),
          },
          (_, j) => ({
            path: i,
            offset: (j * 0.37 + i * 0.13) * p.lengths.at(-1)! * 2,
            speed: 1.4 + ((i + j) % 3) * 0.4,
          }),
        ),
      ),
    [paths],
  );
  // Gulls circle over the water: the rivers' midpoints, or the coast.
  const flocks = useMemo(() => {
    const anchors: Point[] = paths
      .slice(0, 3)
      .map((p) => p.path[Math.floor(p.path.length / 2)]);
    if (!anchors.length && city.surround === "sea")
      anchors.push([110, 110], [-120, 90]);
    return anchors.flatMap((a, k) =>
      Array.from({ length: 7 }, (_, i) => ({
        cx: a[0],
        cz: a[1],
        radius: 7 + ((i * 3 + k) % 5) * 2.2,
        height: 16 + ((i * 7 + k) % 6) * 1.6,
        phase: i * 0.9 + k * 2.1,
        speed: 0.22 + (i % 3) * 0.05,
      })),
    );
  }, [paths, city.surround]);
  // Rooftop plant on the tallest lots breathes steam into the cold air.
  const vents = useMemo(
    () =>
      [...plots]
        .sort((a, b) => b.height - a.height)
        .slice(0, 14)
        .map((p, i) => [
          p.x + ((i % 3) - 1) * p.width * 0.2,
          p.height + 1.35,
          p.z + (((i >> 1) % 3) - 1) * p.depth * 0.2,
        ]),
    [plots],
  );
  const steamGeometry = useMemo(() => {
    const per = 10;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(vents.length * per * 3),
      phase = new Float32Array(vents.length * per);
    vents.forEach((v, i) => {
      for (let k = 0; k < per; k++) {
        pos.set(v, (i * per + k) * 3);
        phase[i * per + k] = k / per + i * 0.137;
      }
    });
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
    return g;
  }, [vents]);
  useEffect(() => () => steamGeometry.dispose(), [steamGeometry]);
  const steamMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STEAM_VERTEX,
        fragmentShader: STEAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uPoint: { value: 14 * dpr },
          uColor: { value: new THREE.Color(night ? "#8e9ab3" : "#f4f6f8") },
        },
      }),
    [dpr, night],
  );
  useEffect(() => () => steamMaterial.dispose(), [steamMaterial]);

  const hulls = useRef<THREE.InstancedMesh>(null);
  const cabins = useRef<THREE.InstancedMesh>(null);
  const gulls = useRef<THREE.InstancedMesh>(null);
  const steam = useRef<THREE.Points>(null);
  const showGulls = !night && !weather.storm && weather.rain < 0.6;
  useFrame((_, dt) => {
    if (!animate) return;
    time.current += Math.min(dt, 0.05);
    const t = time.current;
    boats.forEach((b, i) => {
      const p = paths[b.path];
      const at = along(p.path, p.lengths, b.offset + t * b.speed);
      object.position.set(at.x, waterY + 0.08, at.z);
      object.rotation.set(0, -at.heading, 0);
      object.scale.set(1.5, 1, 1);
      object.updateMatrix();
      hulls.current?.setMatrixAt(i, object.matrix);
      cabins.current?.setMatrixAt(i, object.matrix);
    });
    if (hulls.current) hulls.current.instanceMatrix.needsUpdate = true;
    if (cabins.current) cabins.current.instanceMatrix.needsUpdate = true;
    if (showGulls)
      flocks.forEach((g, i) => {
        const a = g.phase + t * g.speed;
        object.position.set(
          g.cx + Math.cos(a) * g.radius,
          g.height + Math.sin(a * 2.3) * 0.8,
          g.cz + Math.sin(a) * g.radius,
        );
        object.rotation.set(0, -(a + Math.PI / 2), Math.sin(a * 1.3) * 0.25);
        object.scale.set(0.6, 0.35 * Math.sin(t * 7 + g.phase * 5), 0.6);
        object.updateMatrix();
        gulls.current?.setMatrixAt(i, object.matrix);
      });
    if (gulls.current) gulls.current.instanceMatrix.needsUpdate = true;
    if (steam.current)
      (steam.current.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    invalidate();
  });
  if (!animate) return null;
  return (
    <group userData={{ noShadow: true }}>
      {boats.length > 0 && (
        <>
          <instancedMesh
            ref={hulls}
            args={[hullGeometry, undefined, boats.length]}
            frustumCulled={false}
            userData={{ noShadow: true }}
            raycast={() => null}
          >
            <meshStandardMaterial color="#e9e6df" roughness={0.5} />
          </instancedMesh>
          <instancedMesh
            ref={cabins}
            args={[cabinGeometry, undefined, boats.length]}
            frustumCulled={false}
            userData={{ noShadow: true }}
            raycast={() => null}
          >
            <meshStandardMaterial color="#5d6b78" roughness={0.4} />
          </instancedMesh>
        </>
      )}
      {showGulls && flocks.length > 0 && (
        <instancedMesh
          ref={gulls}
          args={[gullGeometry, undefined, flocks.length]}
          frustumCulled={false}
          userData={{ noShadow: true }}
          raycast={() => null}
        >
          <meshBasicMaterial color="#f2f2ee" side={THREE.DoubleSide} />
        </instancedMesh>
      )}
      {winter && (
        <points
          ref={steam}
          geometry={steamGeometry}
          material={steamMaterial}
          frustumCulled={false}
          userData={{ noShadow: true }}
          raycast={() => null}
        />
      )}
    </group>
  );
}
