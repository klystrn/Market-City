"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import {
  Component,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { Company, Layer, Plot, Snapshot } from "@/domain/types";
import { sceneSun } from "@/domain/clock";
import type { CityDefinition } from "@/domain/cities/types";
import { civicSites } from "@/domain/civic";
import type { Season } from "@/domain/seasons";
import { etMinuteOfIso } from "@/domain/intraday";
import MarketDisasters from "./MarketDisasters";
import Terrain from "./Terrain";
import CityTerrain from "./CityTerrain";
import UrbanFabric from "./UrbanFabric";
import CityLandmarks from "./CityLandmarks";
import LandmarkModels from "./LandmarkModels";
import { marketSignals } from "@/domain/landmark-signals";
import BreadthRibbons from "./BreadthRibbons";
import MassColumns from "./MassColumns";
import { plotsFor } from "@/domain/cities/layout-key";
import RoadSigns from "./RoadSigns";
import SignatureBuildings, { signatureTickers } from "./SignatureBuildings";
import Buildings from "./Buildings";
import BreadthGardens from "./BreadthGardens";
import SupplyChainLines from "./SupplyChainLines";
import EarningsArrivals from "./EarningsArrivals";
import IntradayTrails from "./IntradayTrails";
import VolatilityHalos from "./VolatilityHalos";
import PerformanceMonitor, { type QualityTier } from "./PerformanceMonitor";
import Realism from "./Realism";
import Weather from "./Weather";
import Vehicles from "./Vehicles";
import AmbientLife from "./AmbientLife";
import { marketWeather, skyFor, type WeatherState } from "@/domain/weather";
import PerfOverlay, {
  PerfReadout,
  usePerfEnabled,
  type PerfSample,
} from "./PerfOverlay";
import { pct, weightedChange } from "@/domain/analytics";

import type { MapFeatures } from "@/domain/map-features";
type Props = {
  city: CityDefinition;
  mapFeatures: MapFeatures;
  disasterEffects: boolean;
  season: Season;
  snapshot: Snapshot;
  selected: string | null;
  focus: string | null;
  focusedSector: string | null;
  matches: string[] | null;
  dark: boolean;
  layer: Layer;
  reduced: boolean;
  traffic: boolean;
  adaptiveQuality: boolean;
  resetKey: number;
  onSelect: (ticker: string) => void;
  onSector: (sector: string) => void;
  onExplore: (ticker: string) => void;
  onHover: (company: Company | null, x?: number, y?: number) => void;
  onReady: () => void;
  onFailure: () => void;
  onMuseum: () => void;
  earningsVisible: boolean;
  onHideEarnings: () => void;
};
class SceneBoundary extends Component<
  { children: ReactNode; onFailure: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFailure();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
/* One clock for everything that moves on its own (traffic, weather, gulls,
   fires): a frame at most every 1/fps seconds, however many things animate
   and whatever the display's refresh rate. Camera moves still render at full
   rate because they invalidate directly. */
/* Shadow settings handed to <Canvas>. R3F re-applies its `shadows` prop
   whenever the canvas reconfigures (a pixel-ratio change, for one) and
   would otherwise switch shadow mapping off and back to its deprecated
   soft default behind Realism's back, leaving lit materials sampling a
   shadow map that is never drawn. Stable objects, so nothing re-applies
   needlessly; Realism redraws the cached map when it changes. */
const SHADOWS_ON = {
  enabled: true,
  type: THREE.PCFShadowMap,
  autoUpdate: false,
} as const;

function AmbientClock({ running, fps }: { running: boolean; fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => invalidate(), 1000 / fps);
    return () => clearInterval(id);
  }, [running, fps, invalidate]);
  return null;
}

function Camera({
  city,
  focus,
  focusedSector,
  plots,
  reduced,
  resetKey,
}: {
  city: CityDefinition;
  focus: string | null;
  focusedSector: string | null;
  plots: Plot[];
  reduced: boolean;
  resetKey: number;
}) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { invalidate, size } = useThree();
  const overviewZoom = Math.max(
    1.1,
    Math.min(
      city.camera.overviewMax,
      size.width / city.camera.overviewDivisor[0],
      size.height / city.camera.overviewDivisor[1],
    ),
  );
  const overviewZoomRef = useRef(overviewZoom);
  useEffect(() => {
    overviewZoomRef.current = overviewZoom;
  }, [overviewZoom]);
  const desired = useRef<{
    position: THREE.Vector3;
    target: THREE.Vector3;
    zoom: number;
  } | null>(null);
  const keys = useRef(new Set<string>());
  // Wheel zoom is eased rather than stepped: each notch moves a target, and
  // the camera glides to it, keeping the ground under the cursor still. The
  // built-in wheel handler jumped a whole step per notch, which read as
  // jerky on a mouse and twitchy on a trackpad. Pinch zoom on touch screens
  // is left to OrbitControls.
  const zoomGoal = useRef<number | null>(null);
  const zoomAnchor = useRef(new THREE.Vector2());
  const gl = useThree((s) => s.gl);
  const connected = useThree((s) => s.events.connected) as
    | HTMLElement
    | undefined;
  useEffect(() => {
    const element = gl.domElement;
    // OrbitControls listens on R3F's event source, which also holds the HTML
    // labels; catching the wheel on the window first, for anything inside
    // that source, keeps it from also taking its own coarse step.
    const scope = connected ?? element.parentElement ?? element;
    const wheel = (event: WheelEvent) => {
      if (!(event.target instanceof Node) || !scope.contains(event.target))
        return;
      event.preventDefault();
      event.stopPropagation();
      const camera = controls.current?.object as THREE.OrthographicCamera;
      if (!camera) return;
      // Lines and pages become pixels; a trackpad pinch arrives as a
      // ctrl-wheel with small deltas, so it is scaled up to feel the same.
      const pixels =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1) *
        (event.ctrlKey ? 4 : 1);
      const start = zoomGoal.current ?? camera.zoom;
      zoomGoal.current = THREE.MathUtils.clamp(
        start * Math.exp(-THREE.MathUtils.clamp(pixels, -240, 240) * 0.0016),
        overviewZoomRef.current,
        24,
      );
      const rect = element.getBoundingClientRect();
      zoomAnchor.current.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      desired.current = null;
      invalidate();
    };
    window.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () =>
      window.removeEventListener("wheel", wheel, { capture: true });
  }, [gl, connected, invalidate]);
  useEffect(() => {
    const supported = new Set([
      "w",
      "a",
      "s",
      "d",
      "arrowup",
      "arrowleft",
      "arrowdown",
      "arrowright",
    ]);
    const down = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !(event.target instanceof Element) ||
        event.target.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], .company-panel, .radio-panel, .layers-panel, .god-panel, .search-results',
        )
      )
        return;
      const key = event.key.toLowerCase();
      if (!supported.has(key)) return;
      event.preventDefault();
      keys.current.add(key);
      desired.current = null;
      invalidate();
    };
    const up = (event: KeyboardEvent) =>
      keys.current.delete(event.key.toLowerCase());
    const clear = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    document.addEventListener("focusin", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
      document.removeEventListener("focusin", clear);
    };
  }, [invalidate]);
  useEffect(() => {
    const plot = plots.find((p) => p.ticker === focus),
      district = city.districts.find((s) => s.id === focusedSector);
    const target = plot
      ? new THREE.Vector3(plot.x, plot.height * 0.45, plot.z)
      : district
        ? new THREE.Vector3(district.x, 0, district.z)
        : new THREE.Vector3(...city.camera.target);
    desired.current = {
      position: target.clone().add(new THREE.Vector3(...city.camera.offset)),
      target,
      zoom: plot
        ? 15
        : district
          ? Math.max(9, overviewZoom * 1.4)
          : overviewZoom,
    };
    zoomGoal.current = null;
    invalidate();
  }, [focus, focusedSector, plots, resetKey, invalidate, overviewZoom, city]);
  useFrame(({ camera }, dt) => {
    if (controls.current && keys.current.size) {
      const held = keys.current;
      const x =
        Number(held.has("d") || held.has("arrowright")) -
        Number(held.has("a") || held.has("arrowleft"));
      const z =
        Number(held.has("s") || held.has("arrowdown")) -
        Number(held.has("w") || held.has("arrowup"));
      const right = new THREE.Vector3()
        .setFromMatrixColumn(camera.matrixWorld, 0)
        .setY(0)
        .normalize();
      const forward = new THREE.Vector3().crossVectors(
        new THREE.Vector3(0, 1, 0),
        right,
      );
      const offset = right
        .multiplyScalar(x)
        .addScaledVector(forward, -z)
        .normalize()
        .multiplyScalar((Math.min(dt, 0.05) * 480) / camera.zoom);
      const target = controls.current.target;
      offset.x =
        THREE.MathUtils.clamp(target.x + offset.x, -155, 155) - target.x;
      offset.z =
        THREE.MathUtils.clamp(target.z + offset.z, -180, 160) - target.z;
      camera.position.add(offset);
      target.add(offset);
      controls.current.update();
      invalidate();
    }
    if (zoomGoal.current !== null && controls.current) {
      const goal = zoomGoal.current;
      const ortho = camera as THREE.OrthographicCamera;
      const before = groundUnder(ortho, zoomAnchor.current);
      ortho.zoom = reduced
        ? goal
        : THREE.MathUtils.lerp(ortho.zoom, goal, 1 - Math.exp(-dt * 10));
      if (Math.abs(ortho.zoom - goal) < 0.002 * goal) {
        ortho.zoom = goal;
        zoomGoal.current = null;
      }
      ortho.updateProjectionMatrix();
      ortho.updateMatrixWorld();
      const after = groundUnder(ortho, zoomAnchor.current);
      if (before && after) {
        const shift = before.sub(after).setY(0);
        camera.position.add(shift);
        controls.current.target.add(shift);
      }
      controls.current.update();
      invalidate();
    }
    if (!desired.current || !controls.current) return;
    const d = desired.current,
      amount = reduced ? 1 : 1 - Math.exp(-dt * 5);
    camera.position.lerp(d.position, amount);
    controls.current.target.lerp(d.target, amount);
    camera.zoom = THREE.MathUtils.lerp(camera.zoom, d.zoom, amount);
    camera.updateProjectionMatrix();
    controls.current.update();
    if (
      camera.position.distanceTo(d.position) < 0.02 &&
      Math.abs(camera.zoom - d.zoom) < 0.01
    )
      desired.current = null;
    else invalidate();
  });
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={!reduced}
      dampingFactor={0.08}
      minZoom={overviewZoom}
      maxZoom={24}
      zoomSpeed={0.9}
      panSpeed={0.55}
      rotateSpeed={0.6}
      minPolarAngle={0.3}
      maxPolarAngle={1.1}
      onStart={() => {
        desired.current = null;
        zoomGoal.current = null;
      }}
      onChange={() => invalidate()}
      target={[0, 0, 0]}
    />
  );
}
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const zoomRay = new THREE.Raycaster();
/** The ground point under a screen position (normalised device coordinates). */
function groundUnder(camera: THREE.Camera, ndc: THREE.Vector2) {
  zoomRay.setFromCamera(ndc, camera);
  return zoomRay.ray.intersectPlane(groundPlane, new THREE.Vector3());
}
function Labels({ plots, ...props }: Props & { plots: Plot[] }) {
  const [zoom, setZoom] = useState(4.8);
  const last = useRef(4.8);
  useFrame(({ camera }) => {
    if (Math.abs(camera.zoom - last.current) > 0.7) {
      last.current = camera.zoom;
      setZoom(camera.zoom);
    }
  });
  const visible = props.focus
    ? plots.filter((p) => p.ticker === props.focus)
    : zoom > 11
      ? plots
          .filter(
            (p) =>
              !props.focusedSector ||
              props.snapshot.companies.find((c) => c.ticker === p.ticker)
                ?.sector === props.focusedSector,
          )
          .slice(0, 22)
      : zoom > 8.5
        ? plots.filter(
            (p) =>
              p.height > 13 &&
              (!props.focusedSector ||
                props.snapshot.companies.find((c) => c.ticker === p.ticker)
                  ?.sector === props.focusedSector),
          )
        : // Name the city's biggest companies as soon as the towers read
          // as individual buildings, so the skyline is recognisable early.
          zoom > 5.5 && !props.focusedSector
          ? [...plots].sort((a, b) => b.height - a.height).slice(0, 8)
          : [];
  return (
    <>
      {!props.focus &&
        props.city.districts.map((s) => (
          <Html
            key={s.id}
            position={[s.x, 1, s.z + s.depth / 2 - 1]}
            center
            zIndexRange={[4, 0]}
          >
            <button
              className={`district-label ${props.focusedSector && props.focusedSector !== s.id ? "dim" : ""}`}
              aria-label={`Zoom to ${s.short} sector`}
              onClick={() => props.onSector(s.id)}
            >
              <span>{s.short}</span>
              {props.focusedSector === s.id && (
                <small>
                  {props.city.landmarks.find((l) => l.sector === s.id)?.name}
                </small>
              )}
              {(() => {
                // A sector can be empty when the city's universe excludes all
                // of its members, and an empty sector is not a flat one.
                const members = props.snapshot.companies.filter(
                  (c) => c.sector === s.id,
                );
                if (!members.length) return <b className="muted">No members</b>;
                const change = weightedChange(members);
                return (
                  <b className={change >= 0 ? "positive" : "negative"}>
                    {pct(change)}
                  </b>
                );
              })()}
            </button>
          </Html>
        ))}
      {visible.map((p) => (
        <Html
          key={p.ticker}
          position={[
            p.x,
            p.height + (signatureTickers.includes(p.ticker) ? 7 : 4),
            p.z,
          ]}
          center
          zIndexRange={[5, 0]}
        >
          <button
            className="building-label"
            onClick={() => props.onSelect(p.ticker)}
            onDoubleClick={() => props.onExplore(p.ticker)}
          >
            {p.ticker}
          </button>
        </Html>
      ))}
      {props.layer === "catalysts" &&
        !props.focus &&
        props.snapshot.catalysts
          .filter((e) => e.significance >= 0.6)
          .slice(0, 14)
          .map((e) => {
            const p = plots.find((p) => p.ticker === e.ticker);
            return p ? (
              <Html
                key={e.id}
                position={[p.x, p.height + 4, p.z]}
                center
                zIndexRange={[6, 0]}
              >
                <button
                  className="beacon"
                  title={`${e.ticker} · ${e.title}`}
                  aria-label={`${e.ticker}: ${e.title}`}
                  onClick={() => props.onSelect(e.ticker)}
                >
                  !
                </button>
              </Html>
            ) : null;
          })}
    </>
  );
}
function Ready({
  onReady,
  onFailure,
}: {
  onReady: () => void;
  onFailure: () => void;
}) {
  const { gl } = useThree();
  useEffect(() => {
    onReady();
    gl.domElement.setAttribute("tabindex", "0");
    gl.domElement.setAttribute(
      "aria-label",
      "City map. WASD or arrow keys to pan, scroll to zoom.",
    );
    const lost = (event: Event) => {
      event.preventDefault();
      onFailure();
    };
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => gl.domElement.removeEventListener("webglcontextlost", lost);
  }, [onReady, onFailure, gl]);
  return null;
}
function CityScene(props: Props) {
  const [visible, setVisible] = useState(true);
  const [active, setActive] = useState(true);
  const [tier, setTier] = useState<QualityTier>(0);
  const effectiveTier: QualityTier = props.adaptiveQuality ? tier : 0;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const activity = () => {
      setActive(true);
      clearTimeout(timer);
      timer = setTimeout(() => setActive(false), 30000);
    };
    for (const type of ["pointerdown", "pointermove", "wheel", "keydown"])
      window.addEventListener(type, activity, { passive: true });
    timer = setTimeout(() => setActive(false), 30000);
    return () => {
      clearTimeout(timer);
      for (const type of ["pointerdown", "pointermove", "wheel", "keydown"])
        window.removeEventListener(type, activity);
    };
  }, []);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  const structure = props.snapshot.companies
    .map((c) => `${c.ticker}:${c.subsector}:${c.marketCap}`)
    .join("|");
  // Quote updates do not change structural data or reallocate geometry.

  const plots = useMemo(
    () => plotsFor(props.city, props.snapshot.companies),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Geometry depends on the structural signature, not quote ticks.
    [structure, props.city],
  );
  const bounds = useMemo(() => {
    const b = { minX: -60, maxX: 60, minZ: -60, maxZ: 60 };
    for (const p of plots) {
      b.minX = Math.min(b.minX, p.x - p.width);
      b.maxX = Math.max(b.maxX, p.x + p.width);
      b.minZ = Math.min(b.minZ, p.z - p.depth);
      b.maxZ = Math.max(b.maxZ, p.z + p.depth);
    }
    return b;
  }, [plots]);
  // Day and night follow the city's own sun at the snapshot's moment, in
  // ten-minute steps: London at 08:30 is morning whatever Wall Street is
  // doing. Whether the market is trading is shown by the landmarks and the
  // header, not by the sky.
  const sunStep =
    Math.round(Date.parse(props.snapshot.generatedAt) / 600000) * 600000;
  const { latitude, longitude } = props.city.geo;
  const sun = useMemo(
    () => sceneSun(sunStep, latitude, longitude),
    [sunStep, latitude, longitude],
  );
  const night = sun.night;
  const signals = useMemo(
    () =>
      marketSignals(
        props.snapshot,
        props.city.universe === "nasdaq100" ? "Nasdaq-100" : "S&P 500",
      ),
    [props.snapshot, props.city.universe],
  );
  // Landmarks a generated model is drawing; their simplified massing steps
  // aside once the model has loaded. Reset per city.
  const [modelled, setModelled] = useState<Set<string>>(() => new Set());
  const onModelsReady = useCallback((ids: Set<string>) => setModelled(ids), []);
  const trailCompanies = useMemo(() => {
    const byMove = [...props.snapshot.companies].sort(
      (a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent),
    );
    const selected = props.snapshot.companies.find(
      (c) => c.ticker === props.selected,
    );
    const rest = byMove.filter((c) => c.ticker !== selected?.ticker);
    return (selected ? [selected, ...rest] : rest).slice(0, 5);
  }, [props.snapshot.companies, props.selected]);
  const sessionMinute = etMinuteOfIso(props.snapshot.generatedAt);
  const weatherOn = props.mapFeatures.weather;
  const computed = marketWeather(
    props.snapshot,
    props.season,
    props.disasterEffects,
  );
  // Stable identity while the reading is unchanged, so quote ticks that do
  // not move the weather do not rebuild skies or particle fields.
  const weatherKey = JSON.stringify(computed);
  const weather = useMemo<WeatherState>(
    () =>
      weatherOn
        ? (JSON.parse(weatherKey) as WeatherState)
        : {
            sky: skyFor(props.snapshot),
            cloud: 0,
            haze: 0.08,
            rain: 0,
            snow: 0,
            wet: 0,
            storm: false,
            drift: null,
            event: "none",
            label: "",
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the serialised reading.
    [weatherKey, weatherOn],
  );
  const lotCompanies = useMemo(
    () =>
      plots.map((p) =>
        props.snapshot.companies.find((c) => c.ticker === p.ticker)!,
      ),
    [plots, props.snapshot.companies],
  );
  const animate = !props.reduced && visible && active && effectiveTier < 2;
  const winter = props.season === "winter";
  const fogColor = night
    ? weather.rain > 0
      ? "#0f1522"
      : "#121829"
    : props.dark
      ? "#222d2b"
      : "#" +
        new THREE.Color(
          weather.event === "heatwave"
            ? "#efe4cf"
            : winter
              ? "#e6ecf1"
              : "#e9eee6",
        )
          .lerp(new THREE.Color("#c3c9cd"), Math.max(0, weather.cloud - 0.3))
          .getHexString();
  const fogNear = Math.round(700 - weather.haze * 420),
    fogFar = Math.round(1300 - weather.haze * 380);
  const perf = usePerfEnabled();
  const [perfSample, setPerfSample] = useState<PerfSample | null>(null);
  const dpr: [number, number] =
    // The post chain multiplies every pixel's cost (multisampling, AO,
    // bloom, lens), so the full-effects tier renders at a modest ratio.
    effectiveTier >= 1 ? [1, 1] : [1, 1.25];
  return (
    <SceneBoundary onFailure={props.onFailure}>
      <Canvas
        orthographic
        camera={{
          position: props.city.camera.offset,
          zoom: 2,
          near: 0.1,
          far: 1800,
        }}
        dpr={dpr}
        shadows={effectiveTier < 2 ? SHADOWS_ON : false}
        frameloop={visible ? "demand" : "never"}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        }}
      >
        {props.adaptiveQuality && <PerformanceMonitor onTier={setTier} />}
        <AmbientClock
          running={
            animate &&
            (props.traffic ||
              weatherOn ||
              props.mapFeatures.ambient ||
              props.disasterEffects)
          }
          fps={30}
        />
        {/* Once the exchange closes the city reads as evening rather than as
            the same daylight with some windows switched on. Dimmer and cooler,
            with the sun low — which is what makes the lit windows and street
            lamps register as lights instead of bright paint. Kept well above
            true darkness so a company's green or red is still legible. */}
        {/* Flat fill stays low so the sun, its shadows and the sky
            reflections (see Realism) do the modelling; on the plain tier,
            with no shadows, the old brighter fill keeps the city readable. */}
        {/* Cloud takes light from the sun and gives some back as an even
            sky fill, so an overcast city is flatter, not just darker. */}
        <ambientLight
          intensity={
            night
              ? 0.26
              : effectiveTier === 2
                ? props.dark
                  ? 0.95
                  : 0.85
                : (props.dark ? 0.5 : 0.3) +
                  Math.max(0, weather.cloud - 0.25) * 0.45
          }
        />
        <hemisphereLight
          args={[
            night ? "#35456e" : "#ffffff",
            night ? "#161c29" : props.dark ? "#424d48" : "#a2b6a0",
            night ? 0.4 : effectiveTier === 2 ? 0.85 : 0.5,
          ]}
        />
        <Realism
          tier={effectiveTier}
          night={night}
          dark={props.dark}
          bounds={bounds}
          lens={props.mapFeatures.lens}
          weather={weather}
          sun={sun}
          winter={winter}
          shadowKey={`${props.city.id}|${structure}|${JSON.stringify({ ...props.mapFeatures, lens: false })}`}
        />
        <Weather
          weather={weather}
          bounds={bounds}
          night={night}
          tier={effectiveTier}
          animate={animate}
          reduced={props.reduced}
        />
        {/* Haze is the fog: risk-off pulls the horizon in. */}
        <fog attach="fog" args={[fogColor, fogNear, fogFar]} />
        <group position={[0, -0.5, 0]}>
          {props.city.bespokeTerrain ? (
            <Terrain
              mapFeatures={props.mapFeatures}
              dark={props.dark}
              plots={plots}
              season={props.season}
              relativeVolume={
                props.snapshot.companies.reduce(
                  (a, c) => a + c.relativeVolume,
                  0,
                ) / props.snapshot.companies.length
              }
              modelled={modelled}
              breadth={signals.breadth}
            />
          ) : (
            <>
              <CityTerrain
                city={props.city}
                plots={plots}
                dark={props.dark}
                season={props.season}
                districtPads={props.mapFeatures.labels}
              />
              {props.mapFeatures.civic && (
                <CityLandmarks
                  landmarks={props.city.landmarks}
                  season={props.season}
                  labels={props.mapFeatures.labels}
                  modelled={modelled}
                  signals={signals}
                  animate={animate}
                />
              )}
            </>
          )}
          {props.mapFeatures.civic && (
            <LandmarkModels
              key={props.city.id}
              landmarks={props.city.landmarks}
              signals={signals}
              night={night}
              animate={animate}
              onReady={onModelsReady}
            />
          )}
          {/* The ordinary city between the company lots. Drawn for every city
              from one generator, so a layout change cannot leave one of them
              looking like a diagram and the others like a place. */}
          {props.mapFeatures.context && (
            <UrbanFabric
              city={props.city}
              plots={plots}
              season={props.season}
              dark={props.dark}
              night={night}
              // A struggling device thins the fabric rather than losing it.
              // Dropping it entirely would not read as lower detail; it would
              // read as a city that is missing most of its buildings.
              detail={
                effectiveTier === 2 ? 0.34 : effectiveTier === 1 ? 0.6 : 1
              }
            />
          )}
          {props.mapFeatures.breadthRibbons && (
            <BreadthRibbons
              city={props.city}
              companies={props.snapshot.companies}
              dark={props.dark}
            />
          )}
          {props.mapFeatures.massColumns && (
            <MassColumns
              districts={props.city.districts}
              companies={props.snapshot.companies}
              dark={props.dark}
            />
          )}
          <MarketDisasters
            snapshot={props.snapshot}
            plots={plots}
            reduced={props.reduced || !visible || !active}
            enabled={props.disasterEffects}
          />
          {props.mapFeatures.signs && props.city.bespokeTerrain && (
            <RoadSigns
              focusedSector={
                props.focus
                  ? (props.snapshot.companies.find(
                      (c) => c.ticker === props.focus,
                    )?.sector ?? null)
                  : props.focusedSector
              }
            />
          )}
          {props.city.districts.map((s) => (
            <mesh
              key={s.id}
              position={[s.x, 1.07, s.z]}
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                props.onSector(s.id);
              }}
            >
              <planeGeometry args={[s.width, s.depth]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          ))}
          {props.mapFeatures.civic &&
            (() => {
              const museum = props.city.bespokeTerrain
                ? civicSites.find((s) => s.id === "museum")!
                : (props.city.landmarks.find((l) => l.kind === "museum") ??
                  props.city.landmarks[0]);
              return (
                <mesh
                  position={[museum.x, 1.13, museum.z]}
                  rotation={[-Math.PI / 2, 0, 0]}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onMuseum();
                  }}
                >
                  <circleGeometry args={[museum.radius, 24]} />
                  <meshBasicMaterial
                    transparent
                    opacity={0}
                    depthWrite={false}
                  />
                </mesh>
              );
            })()}
          {props.mapFeatures.breadthGardens && (
            <BreadthGardens
              companies={props.snapshot.companies}
              districts={props.city.districts}
              landmarks={props.city.landmarks}
            />
          )}
          <Buildings
            night={night}
            realShadows={effectiveTier < 2}
            plots={plots}
            companies={props.snapshot.companies}
            dark={props.dark}
            matches={props.matches}
            focus={props.focus}
            selected={props.selected}
            onSelect={props.onSelect}
            onExplore={props.onExplore}
            onHover={props.onHover}
          />
          {props.mapFeatures.brands && (
            <SignatureBuildings
              plots={plots}
              companies={props.snapshot.companies}
              focus={props.focus}
              matches={props.matches}
              onSelect={props.onSelect}
              onExplore={props.onExplore}
              onHover={props.onHover}
            />
          )}
          <Vehicles
            lights={night || weather.rain > 0 || weather.snow > 0}
            city={props.city}
            plots={plots}
            companies={lotCompanies}
            enabled={
              props.traffic &&
              !props.reduced &&
              visible &&
              active &&
              effectiveTier < 2
            }
          />
          {props.mapFeatures.ambient && (
            <AmbientLife
              city={props.city}
              plots={plots}
              winter={winter}
              night={night}
              weather={weather}
              animate={animate}
            />
          )}
          {props.mapFeatures.connections && (
            <SupplyChainLines
              plots={plots}
              selected={props.selected}
              dark={props.dark}
              onSelect={props.onSelect}
            />
          )}
          {props.mapFeatures.trails && effectiveTier < 2 && !props.reduced && (
            <IntradayTrails
              plots={plots}
              companies={trailCompanies}
              minute={sessionMinute}
              dark={props.dark}
            />
          )}
          {props.mapFeatures.halos && effectiveTier < 2 && (
            <VolatilityHalos
              plots={plots}
              companies={props.snapshot.companies}
              dark={props.dark}
            />
          )}
          {props.mapFeatures.transit &&
            props.earningsVisible &&
            !props.selected && (
              <EarningsArrivals
                catalysts={props.snapshot.catalysts}
                now={Date.parse(props.snapshot.generatedAt)}
                station={
                  props.city.bespokeTerrain
                    ? civicSites.find((s) => s.id === "station")!
                    : (props.city.landmarks.find(
                        (l) => l.kind === "terminal",
                      ) ?? props.city.districts[0])
                }
                onSelect={props.onSelect}
                onDismiss={props.onHideEarnings}
              />
            )}
          {props.mapFeatures.labels && <Labels {...props} plots={plots} />}
        </group>
        <Camera
          city={props.city}
          focus={props.focus}
          focusedSector={props.focusedSector}
          plots={plots}
          reduced={props.reduced}
          resetKey={props.resetKey}
        />
        <Ready onReady={props.onReady} onFailure={props.onFailure} />
        {perf && <PerfOverlay onSample={setPerfSample} />}
      </Canvas>
      {perf && <PerfReadout sample={perfSample} />}
    </SceneBoundary>
  );
}
export default memo(CityScene);
