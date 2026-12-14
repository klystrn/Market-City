import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { HorizontalTiltShiftShader } from "three/examples/jsm/shaders/HorizontalTiltShiftShader.js";
import { VerticalTiltShiftShader } from "three/examples/jsm/shaders/VerticalTiltShiftShader.js";
import type { QualityTier } from "./PerformanceMonitor";
import { sunFor, type WeatherState } from "@/domain/weather";

/*
 * Light, shadow and lens for the city: what turns flat-shaded massing into
 * something that reads as a photographed model.
 *
 * - A procedural sky is baked into an environment map (no network fetch), so
 *   glass and water reflect a believable sky instead of nothing.
 * - One sun casts soft shadows. Nothing that casts shadows moves (traffic is
 *   unlit and casts none), so the shadow map is drawn only when the city's
 *   structure, layers or lighting change, never per frame.
 * - Ambient occlusion grounds buildings in their streets; bloom lets lit
 *   windows and lamps glow after the close.
 *
 * Every step is gated by the adaptive quality tier: tier 0 has everything,
 * tier 1 drops AO, tier 2 is the plain renderer with no shadows.
 */

export interface CityBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface Props {
  tier: QualityTier;
  night: boolean;
  dark: boolean;
  bounds: CityBounds;
  /** Changes whenever the shadow-casting geometry may have changed. */
  shadowKey: string;
  /** Miniature-lens depth of field. */
  lens: boolean;
  weather: WeatherState;
  /** Exchange-clock minute (New York); places the sun. */
  minute: number;
  winter: boolean;
}

const SKY = {
  day: {
    top: "#6f9bd1",
    horizon: "#e6eef2",
    ground: "#8a8f86",
    sun: "#fff3df",
  },
  dark: {
    top: "#5b7aa0",
    horizon: "#c9d3d6",
    ground: "#4b524c",
    sun: "#ffeccc",
  },
  night: {
    top: "#0b1222",
    horizon: "#2a3552",
    ground: "#0c0f16",
    sun: "#a9b9e6",
  },
};

const OVERCAST = { top: "#8d97a3", horizon: "#c9ced1", ground: "#6f736f" };
const GOLDEN = "#f3c58f";

/* Sky colours for the reflection map: the clear palette greyed towards an
   overcast sky by cloud cover, with a warm horizon when the sun is low. */
function skyColours(
  night: boolean,
  dark: boolean,
  cloud: number,
  haze: number,
  warmth: number,
) {
  const base = night ? SKY.night : dark ? SKY.dark : SKY.day;
  if (night) return base;
  const grey = Math.min(1, Math.max(0, (cloud - 0.2) / 0.8)) * 0.85;
  const mix = (a: string, b: string, t: number) =>
    "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
  return {
    top: mix(base.top, OVERCAST.top, grey),
    horizon: mix(
      mix(base.horizon, OVERCAST.horizon, Math.max(grey, haze * 0.6)),
      GOLDEN,
      warmth * 0.55 * (1 - grey),
    ),
    ground: mix(base.ground, OVERCAST.ground, grey),
    sun: mix(base.sun, GOLDEN, warmth * 0.7),
  };
}

function skyScene(
  c: { top: string; horizon: string; ground: string; sun: string },
  night: boolean,
  sunGlow: number,
  sunDir: THREE.Vector3,
) {
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(c.top) },
        horizon: { value: new THREE.Color(c.horizon) },
        ground: { value: new THREE.Color(c.ground) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top, horizon, ground;
        varying vec3 vDir;
        void main() {
          float h = vDir.y;
          vec3 c = h > 0.0
            ? mix(horizon, top, pow(h, 0.55))
            : mix(horizon, ground, pow(-h, 0.35));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(sky);
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 16, 8),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(c.sun).multiplyScalar(night ? 3 : 24 * sunGlow),
    }),
  );
  sun.position.copy(sunDir).multiplyScalar(42);
  scene.add(sun);
  return scene;
}

const NIGHT_SUN = new THREE.Vector3(-70, 26, 20).normalize();

export default function Realism({
  lens,
  tier,
  night,
  dark,
  bounds,
  shadowKey,
  weather,
  minute,
  winter,
}: Props) {
  // Renderer objects are read inside effects and frames, never captured from
  // render, so the React compiler sees no mutation of hook values.
  const get = useThree((s) => s.get);
  // The sun follows the exchange clock in ten-minute steps (each step
  // redraws the shadow map and the reflection sky, so not every tick).
  const step = Math.round(minute / 10) * 10;
  const sun = useMemo(() => sunFor(step), [step]);
  const sunDir = useMemo(
    () => (night ? NIGHT_SUN : new THREE.Vector3(...sun.direction)),
    [night, sun],
  );
  const warmth = night ? 0 : sun.warmth;
  const shadows = tier < 2;
  // Cloud softens and dims direct sun; heat sharpens it.
  const overcast = Math.max(0, (weather.cloud - 0.25) / 0.75);
  const heat = weather.event === "heatwave" ? 1 : 0;
  const cloudQ = Math.round(weather.cloud * 10) / 10,
    hazeQ = Math.round(weather.haze * 10) / 10,
    warmQ = Math.round(warmth * 10) / 10;

  // ---- environment ---------------------------------------------------------
  useEffect(() => {
    const { gl, scene } = get();
    const pmrem = new THREE.PMREMGenerator(gl);
    const sky = skyScene(
      skyColours(night, dark, cloudQ, hazeQ, warmQ),
      night,
      1 - Math.max(0, (cloudQ - 0.25) / 0.75) * 0.9,
      sunDir,
    );
    const env = pmrem.fromScene(sky, 0.02).texture;
    scene.environment = env;
    scene.environmentIntensity = night ? 0.35 : 0.7 + cloudQ * 0.15;
    sky.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    pmrem.dispose();
    return () => {
      if (scene.environment === env) scene.environment = null;
      env.dispose();
    };
  }, [get, night, dark, sunDir, cloudQ, hazeQ, warmQ]);

  // ---- shadows ---------------------------------------------------------------
  const light = useRef<THREE.DirectionalLight>(null);
  const cx = (bounds.minX + bounds.maxX) / 2,
    cz = (bounds.minZ + bounds.maxZ) / 2,
    half =
      Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 12;
  useEffect(() => {
    const { gl, scene } = get();
    gl.shadowMap.enabled = shadows;
    // PCFSoftShadowMap is deprecated in three r183 and swapped for PCF only
    // inside the shadow pass; asking for it left materials compiled against
    // one type and the depth texture made for another (failed draws).
    gl.shadowMap.type = THREE.PCFShadowMap;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    // Turning shadows on or off changes every lit shader.
    scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => (m.needsUpdate = true));
      }
    });
  }, [get, shadows]);
  useEffect(() => {
    const l = light.current;
    if (!l) return;
    const { gl } = get();
    const size = tier === 0 ? 4096 : 2048;
    if (l.shadow.mapSize.x !== size) {
      l.shadow.mapSize.set(size, size);
      l.shadow.map?.dispose();
      l.shadow.map = null;
    }
    const cam = l.shadow.camera;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 1;
    cam.far = 900;
    cam.updateProjectionMatrix();
    l.target.position.set(cx, 0, cz);
    l.position.set(cx, 0, cz).addScaledVector(sunDir, 400);
    l.target.updateMatrixWorld();
    gl.shadowMap.needsUpdate = true;
  }, [get, tier, half, cx, cz, sunDir]);

  // Opt meshes into shadows by material: lit, opaque surfaces cast and
  // receive; unlit overlays, labels, traffic and translucent effects do not.
  // Re-checked each rendered frame (cheap), and the shadow map is redrawn
  // only when the set of casters actually changes.
  const casters = useRef("");
  const warm = useRef(0);
  useEffect(() => {
    warm.current = 0;
  }, [shadowKey, night, tier, sunDir]);
  const tick = useRef(0);
  useFrame(({ gl, scene }) => {
    if (!shadows) return;
    // A full scene walk is cheap but not free: while things animate, look
    // only every 15th frame unless a change is still settling.
    if (warm.current >= SETTLE && tick.current++ % 15 !== 0) return;
    let count = 0,
      instances = 0;
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.noShadow) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const lit =
        m instanceof THREE.MeshStandardMaterial ||
        m instanceof THREE.MeshLambertMaterial ||
        m instanceof THREE.MeshPhongMaterial;
      const solid = lit && !m.transparent;
      o.castShadow = solid;
      o.receiveShadow = lit;
      if (solid && o.visible) {
        count++;
        if (o instanceof THREE.InstancedMesh) instances += o.count;
      }
    });
    const key = `${count}:${instances}`;
    // A few frames after any change let late geometry and textures settle.
    if (key !== casters.current || warm.current < SETTLE) {
      casters.current = key;
      warm.current++;
      gl.shadowMap.needsUpdate = true;
    }
  }, -1);

  return (
    <>
      <directionalLight
        ref={light}
        castShadow={shadows}
        intensity={night ? 0.34 : 3 * (1 - overcast * 0.72) * (1 + heat * 0.12)}
        color={
          night
            ? "#6f86b8"
            : "#" +
              new THREE.Color(heat ? "#ffe6bf" : "#fff1d6")
                .lerp(new THREE.Color("#ffbf80"), warmth * 0.75)
                .lerp(new THREE.Color("#e8eef5"), overcast * 0.7)
                .getHexString()
        }
        shadow-bias={-0.0004}
        shadow-normalBias={0.06}
        shadow-radius={3 + overcast * 7}
        shadow-intensity={1 - overcast * 0.45}
      />
      {/* Winter light: a cold sky fill, so snow in shade reads blue. */}
      {winter && !night && (
        <hemisphereLight args={["#aac4ee", "#ffffff", 0.35]} />
      )}
      {tier < 2 && (
        <PostChain
          ao={tier === 0}
          night={night}
          lens={lens}
          grade={gradeFor(weather, night)}
        />
      )}
    </>
  );
}

/* A light colour grade from the weather, applied in linear light before
   tone mapping: overcast and rain desaturate and cool the frame, a
   heatwave warms it. Never strong enough to change a building's hue class. */
interface Grade {
  saturation: number;
  gain: [number, number, number];
}
function gradeFor(w: WeatherState, night: boolean): Grade {
  const o = Math.max(0, (w.cloud - 0.3) / 0.7);
  const wet = Math.max(w.rain, w.snow);
  if (w.event === "heatwave" && !night)
    return { saturation: 1.04, gain: [1.05, 1.0, 0.9] };
  const sat = 1 - 0.3 * o - 0.08 * wet - 0.08 * w.haze;
  const cool = (night ? 0.4 : 1) * (0.1 * o + 0.04 * wet);
  return {
    saturation: Math.round(sat * 100) / 100,
    gain: [
      Math.round((1 - cool * 1.2) * 100) / 100,
      Math.round((1 - cool * 0.7) * 100) / 100,
      1,
    ],
  };
}
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    saturation: { value: 1 },
    gain: { value: new THREE.Vector3(1, 1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform vec3 gain;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation) * gain;
      gl_FragColor = c;
    }`,
};

/* Ambient occlusion and bloom are both soft, low-frequency effects: computed
   at half resolution they look the same and cost a quarter of the pixels
   (GTAO also re-renders the whole scene for its normals, at that size). */
class HalfGTAOPass extends GTAOPass {
  setSize(width: number, height: number) {
    super.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  }
}
class HalfBloomPass extends UnrealBloomPass {
  setSize(width: number, height: number) {
    super.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
  }
}

interface Chain {
  grade: ShaderPass;
  tilt: ShaderPass[];
  composer: EffectComposer;
  gtao: GTAOPass | null;
  bloom: UnrealBloomPass;
}

/* Takes over rendering (useFrame priority 1) while mounted. */
/* How far the lens blur reaches at the frame's top and bottom edges, in
   pixels per sample step: enough to read as a photographed miniature, not
   enough to hide which building is which. */
const TILT = 3.4;
/* Shadow-map redraws after a change, while late geometry settles. Each is a
   full-scene depth render into a 4096² map, so keep this small. */
const SETTLE = 5;

function PostChain({
  ao,
  night,
  lens,
  grade,
}: {
  ao: boolean;
  night: boolean;
  lens: boolean;
  grade: Grade;
}) {
  const get = useThree((s) => s.get);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const dpr = useThree((s) => s.viewport.dpr);
  const chain = useRef<Chain | null>(null);
  useEffect(() => {
    const { gl, scene, camera } = get();
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 2,
    });
    const composer = new EffectComposer(gl, target);
    composer.addPass(new RenderPass(scene, camera));
    let gtao: GTAOPass | null = null;
    if (ao) {
      gtao = new HalfGTAOPass(scene, camera, 1, 1);
      gtao.updateGtaoMaterial({
        radius: 2.2,
        distanceExponent: 1.4,
        thickness: 4,
        scale: 1.1,
        samples: 8,
      });
      gtao.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 5,
        rings: 2,
        samples: 12,
      });
      gtao.blendIntensity = 0.9;
      composer.addPass(gtao);
    }
    const bloom = new HalfBloomPass(new THREE.Vector2(1, 1), 0.4, 0.5, 1.0);
    composer.addPass(bloom);
    // A tilt-shift band: sharp through the middle of the frame, softening
    // towards the top and bottom as a real shift lens does.
    const tilt = lens
      ? [
          new ShaderPass(HorizontalTiltShiftShader),
          new ShaderPass(VerticalTiltShiftShader),
        ]
      : [];
    tilt.forEach((p) => {
      p.uniforms.r.value = 0.52;
      composer.addPass(p);
    });
    const gradePass = new ShaderPass(GradeShader);
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());
    chain.current = { composer, gtao, bloom, tilt, grade: gradePass };
    get().invalidate();
    return () => {
      chain.current = null;
      gtao?.dispose();
      composer.dispose();
      target.dispose();
    };
  }, [get, ao, lens]);
  useEffect(() => {
    const c = chain.current;
    if (!c) return;
    // By day only true highlights (sun glints) bloom; bright surfaces such
    // as snow must not. After the close, lit windows and lamps do.
    // By day nothing should bloom, so the pass is skipped outright.
    c.bloom.enabled = night;
    c.bloom.strength = 0.55;
    c.bloom.threshold = night ? 1.0 : 2.5;
    c.composer.setPixelRatio(dpr);
    c.composer.setSize(width, height);
    if (c.tilt.length) {
      c.tilt[0].uniforms.h.value = TILT / width;
      c.tilt[1].uniforms.v.value = TILT / height;
    }
    get().invalidate();
  }, [get, night, width, height, dpr, ao, lens]);
  const [sat, gr, gg, gb] = [grade.saturation, ...grade.gain];
  useEffect(() => {
    const c = chain.current;
    if (!c) return;
    c.grade.uniforms.saturation.value = sat;
    c.grade.uniforms.gain.value.set(gr, gg, gb);
    get().invalidate();
  }, [get, sat, gr, gg, gb, ao, lens]);
  useFrame(({ gl, scene, camera }) => {
    if (chain.current) chain.current.composer.render();
    else gl.render(scene, camera);
  }, 1);
  return null;
}
