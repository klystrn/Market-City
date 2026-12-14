import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { WeatherState } from "@/domain/weather";
import { atmosphere, installAtmosphere } from "./atmosphere";
import type { CityBounds } from "./Realism";
import type { QualityTier } from "./PerformanceMonitor";

installAtmosphere();

/*
 * The market weather drawn in the city (see domain/weather.ts): cloud
 * shadows drifting across the streets, rain or snow as capped particle
 * fields that move entirely on the GPU, seasonal drift, and wet streets.
 * Nothing here is simulated physics; every particle is a closed-form path.
 */

const RAIN_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uHeight;
uniform float uSpeed;
uniform float uLength;
uniform vec2 uWind;
uniform vec3 uOrigin;
uniform vec2 uSize;
attribute float aEnd;
varying float vFade;
void main() {
  float y = mod(position.z * uHeight - uTime * uSpeed, uHeight);
  vec3 p = uOrigin + vec3(position.x * uSize.x, y, position.y * uSize.y);
  vec3 dir = normalize(vec3(uWind.x, -1.0, uWind.y));
  p -= dir * uLength * aEnd;
  vFade = (1.0 - aEnd * 0.85) * smoothstep(0.0, 6.0, y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RAIN_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vFade;
void main() {
  gl_FragColor = vec4(uColor, uOpacity * vFade);
}`;

const FLAKE_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uHeight;
uniform float uSpeed;
uniform float uSway;
uniform float uPoint;
uniform vec3 uOrigin;
uniform vec2 uSize;
varying float vFade;
varying float vTint;
void main() {
  float phase = position.z;
  float y = mod(phase * uHeight - uTime * uSpeed * (0.7 + 0.6 * fract(phase * 7.3)), uHeight);
  vec3 p = uOrigin + vec3(position.x * uSize.x, y, position.y * uSize.y);
  p.x += sin(uTime * 0.8 + phase * 40.0) * uSway;
  p.z += cos(uTime * 0.6 + phase * 23.0) * uSway;
  vFade = smoothstep(0.0, 5.0, y) * smoothstep(uHeight, uHeight - 8.0, y);
  vTint = fract(phase * 13.7);
  gl_PointSize = uPoint * (0.7 + 0.6 * fract(phase * 3.1));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FLAKE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uOpacity;
varying float vFade;
varying float vTint;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.15, d);
  gl_FragColor = vec4(mix(uColor, uColor2, vTint), a * uOpacity * vFade);
}`;

function seeds(count: number, seed: number) {
  // Deterministic scatter: the same market reading always draws the same sky.
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return Array.from({ length: count }, () => [rand(), rand(), rand()]);
}

function useField(bounds: CityBounds) {
  const pad = 40;
  return useMemo(
    () => ({
      origin: new THREE.Vector3(bounds.minX - pad, 0, bounds.minZ - pad),
      size: new THREE.Vector2(
        bounds.maxX - bounds.minX + pad * 2,
        bounds.maxZ - bounds.minZ + pad * 2,
      ),
    }),
    [bounds],
  );
}

function Rain({
  bounds,
  intensity,
  storm,
  night,
  tier,
  time,
}: {
  bounds: CityBounds;
  intensity: number;
  storm: boolean;
  night: boolean;
  tier: QualityTier;
  time: { current: number };
}) {
  const field = useField(bounds);
  const count = Math.round((tier === 0 ? 7000 : 3500) * intensity);
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 6),
      end = new Float32Array(count * 2);
    seeds(count, 7).forEach(([x, z, p], i) => {
      pos.set([x, z, p, x, z, p], i * 6);
      end.set([0, 1], i * 2);
    });
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
    return g;
  }, [count]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RAIN_VERTEX,
        fragmentShader: RAIN_FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uHeight: { value: 90 },
          uSpeed: { value: 70 },
          uLength: { value: 2.2 },
          uWind: { value: new THREE.Vector2() },
          uOrigin: { value: new THREE.Vector3() },
          uSize: { value: new THREE.Vector2() },
          uColor: { value: new THREE.Color() },
          uOpacity: { value: 0.3 },
        },
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  const lines = useRef<THREE.LineSegments>(null);
  useFrame(() => {
    if (!lines.current) return;
    const u = (lines.current.material as THREE.ShaderMaterial).uniforms;
    u.uTime.value = time.current;
    u.uOrigin.value.copy(field.origin);
    u.uSize.value.copy(field.size);
    u.uWind.value.set(storm ? 0.45 : 0.12, storm ? 0.2 : 0.05);
    u.uSpeed.value = storm ? 95 : 70;
    u.uLength.value = storm ? 3.2 : 2.2;
    u.uColor.value.set(night ? "#9fb1cf" : "#c4cfd8");
    u.uOpacity.value = (night ? 0.38 : 0.3) + intensity * 0.12;
  });
  return (
    <lineSegments
      ref={lines}
      geometry={geometry}
      material={material}
      frustumCulled={false}
      userData={{ noShadow: true }}
      raycast={() => null}
    />
  );
}

const FLAKES = {
  snow: {
    colors: ["#ffffff", "#e7eef8"],
    speed: 7,
    sway: 1.6,
    point: 3.2,
    opacity: 0.9,
  },
  flurries: {
    colors: ["#ffffff", "#eef3fa"],
    speed: 6,
    sway: 2.2,
    point: 2.6,
    opacity: 0.8,
  },
  petals: {
    colors: ["#f7b9cf", "#fde3ec"],
    speed: 3.2,
    sway: 3.5,
    point: 3,
    opacity: 0.85,
  },
  leaves: {
    colors: ["#d98a2b", "#b45d2a"],
    speed: 3.6,
    sway: 3,
    point: 3.2,
    opacity: 0.85,
  },
} as const;

function Flakes({
  bounds,
  kind,
  count,
  time,
}: {
  bounds: CityBounds;
  kind: keyof typeof FLAKES;
  count: number;
  time: { current: number };
}) {
  const field = useField(bounds);
  const dpr = useThree((s) => s.viewport.dpr);
  const spec = FLAKES[kind];
  const height = kind === "snow" || kind === "flurries" ? 80 : 40;
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(seeds(count, 11).flat()), 3),
    );
    return g;
  }, [count]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLAKE_VERTEX,
        fragmentShader: FLAKE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uHeight: { value: height },
          uSpeed: { value: spec.speed },
          uSway: { value: spec.sway },
          uPoint: { value: spec.point * dpr },
          uOrigin: { value: new THREE.Vector3() },
          uSize: { value: new THREE.Vector2() },
          uColor: { value: new THREE.Color(spec.colors[0]) },
          uColor2: { value: new THREE.Color(spec.colors[1]) },
          uOpacity: { value: spec.opacity },
        },
      }),
    [spec, dpr, height],
  );
  useEffect(() => () => material.dispose(), [material]);
  const points = useRef<THREE.Points>(null);
  useFrame(() => {
    if (!points.current) return;
    const u = (points.current.material as THREE.ShaderMaterial).uniforms;
    u.uTime.value = time.current;
    u.uOrigin.value.copy(field.origin);
    u.uSize.value.copy(field.size);
  });
  return (
    <points
      ref={points}
      geometry={geometry}
      material={material}
      frustumCulled={false}
      userData={{ noShadow: true }}
      raycast={() => null}
    />
  );
}

/* Standing floodwater on low ground: soft-edged pools across the open land
   between blocks, just below kerb height, so streets and buildings stand
   proud of it. Drawn only for the flood event. */
function floodMask() {
  if (typeof document === "undefined") return null;
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, size, size);
  for (const [x, y, r] of seeds(90, 23)) {
    const radius = 18 + r * 46;
    const grad = g.createRadialGradient(
      x * size,
      y * size,
      0,
      x * size,
      y * size,
      radius,
    );
    grad.addColorStop(0, "rgba(255,255,255,0.95)");
    grad.addColorStop(0.65, "rgba(255,255,255,0.8)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x * size, y * size, radius, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function Flood({ bounds }: { bounds: CityBounds }) {
  const mask = useMemo(() => floodMask(), []);
  useEffect(() => () => mask?.dispose(), [mask]);
  const w = bounds.maxX - bounds.minX + 60,
    d = bounds.maxZ - bounds.minZ + 60;
  return (
    <mesh
      position={[
        (bounds.minX + bounds.maxX) / 2,
        0.5,
        (bounds.minZ + bounds.maxZ) / 2,
      ]}
      rotation={[-Math.PI / 2, 0, 0]}
      userData={{ noShadow: true }}
      raycast={() => null}
    >
      <planeGeometry args={[w, d]} />
      <meshStandardMaterial
        color="#55767a"
        roughness={0.06}
        metalness={0.2}
        alphaMap={mask}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}

export default function Weather({
  weather,
  bounds,
  night,
  tier,
  animate,
  reduced,
}: {
  weather: WeatherState;
  bounds: CityBounds;
  night: boolean;
  tier: QualityTier;
  /** Drift and fall; off when idle, hidden or on reduced motion. */
  animate: boolean;
  /** Reduced motion: no particles, only the still cues (light, wet, cloud). */
  reduced: boolean;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const time = useRef(0);
  // Cloud shadows only where there is sun to cast them; after the close the
  // overcast is carried by the dimmer light and the fog instead.
  const cover = night || tier === 2 ? 0 : weather.cloud;
  useEffect(() => {
    atmosphere.cloudCover.value = cover;
    atmosphere.cloudDark.value = 0.45 + 0.25 * weather.cloud;
    atmosphere.wetness.value = tier === 2 ? 0 : weather.wet;
    invalidate();
  }, [cover, weather.cloud, weather.wet, tier, invalidate]);
  useEffect(
    () => () => {
      atmosphere.cloudCover.value = 0;
      atmosphere.wetness.value = 0;
    },
    [],
  );
  const moving =
    cover > 0 || weather.rain > 0 || weather.snow > 0 || !!weather.drift;
  useFrame((_, dt) => {
    if (!animate || !moving) return;
    time.current += Math.min(dt, 0.05);
    atmosphere.cloudTime.value = time.current;
    // Frames come from the scene's ambient clock, not from here.
  });
  const flood = weather.event === "flood" && tier < 2;
  if (reduced || tier === 2) return flood ? <Flood bounds={bounds} /> : null;
  const flakes = tier === 0 ? 1 : 0.5;
  return (
    <>
      {flood && <Flood bounds={bounds} />}
      {weather.rain > 0 && (
        <Rain
          bounds={bounds}
          intensity={weather.rain}
          storm={weather.storm}
          night={night}
          tier={tier}
          time={time}
        />
      )}
      {weather.snow > 0 && (
        <Flakes
          bounds={bounds}
          kind="snow"
          count={Math.round(9000 * weather.snow * flakes)}
          time={time}
        />
      )}
      {weather.drift && (
        <Flakes
          bounds={bounds}
          kind={weather.drift}
          count={Math.round(
            (weather.drift === "flurries" ? 2400 : 700) * flakes,
          )}
          time={time}
        />
      )}
    </>
  );
}
