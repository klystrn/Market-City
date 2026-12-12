import { useEffect, useRef } from "react";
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

function skyScene(night: boolean, dark: boolean, sunDir: THREE.Vector3) {
  const c = night ? SKY.night : dark ? SKY.dark : SKY.day;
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
      color: new THREE.Color(c.sun).multiplyScalar(night ? 3 : 24),
    }),
  );
  sun.position.copy(sunDir).multiplyScalar(42);
  scene.add(sun);
  return scene;
}

const DAY_SUN = new THREE.Vector3(-35, 65, 35).normalize();
const NIGHT_SUN = new THREE.Vector3(-70, 26, 20).normalize();

export default function Realism({
  lens,
  tier,
  night,
  dark,
  bounds,
  shadowKey,
}: Props) {
  // Renderer objects are read inside effects and frames, never captured from
  // render, so the React compiler sees no mutation of hook values.
  const get = useThree((s) => s.get);
  const sunDir = night ? NIGHT_SUN : DAY_SUN;
  const shadows = tier < 2;

  // ---- environment ---------------------------------------------------------
  useEffect(() => {
    const { gl, scene } = get();
    const pmrem = new THREE.PMREMGenerator(gl);
    const sky = skyScene(night, dark, sunDir);
    const env = pmrem.fromScene(sky, 0.02).texture;
    scene.environment = env;
    scene.environmentIntensity = night ? 0.35 : 0.7;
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
  }, [get, night, dark, sunDir]);

  // ---- shadows ---------------------------------------------------------------
  const light = useRef<THREE.DirectionalLight>(null);
  const cx = (bounds.minX + bounds.maxX) / 2,
    cz = (bounds.minZ + bounds.maxZ) / 2,
    half =
      Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 12;
  useEffect(() => {
    const { gl, scene } = get();
    gl.shadowMap.enabled = shadows;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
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
  }, [shadowKey, night, tier]);
  useFrame(({ gl, scene }) => {
    if (!shadows) return;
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
    if (key !== casters.current || warm.current < 30) {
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
        intensity={night ? 0.34 : 2.6}
        color={night ? "#6f86b8" : "#fff1d6"}
        shadow-bias={-0.0004}
        shadow-normalBias={0.06}
        shadow-radius={3}
      />
      {tier < 2 && <PostChain ao={tier === 0} night={night} lens={lens} />}
    </>
  );
}

interface Chain {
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

function PostChain({
  ao,
  night,
  lens,
}: {
  ao: boolean;
  night: boolean;
  lens: boolean;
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
      samples: 4,
    });
    const composer = new EffectComposer(gl, target);
    composer.addPass(new RenderPass(scene, camera));
    let gtao: GTAOPass | null = null;
    if (ao) {
      gtao = new GTAOPass(scene, camera, 1, 1);
      gtao.updateGtaoMaterial({
        radius: 2.2,
        distanceExponent: 1.4,
        thickness: 4,
        scale: 1.1,
        samples: 12,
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
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.5, 1.0);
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
    composer.addPass(new OutputPass());
    chain.current = { composer, gtao, bloom, tilt };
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
    c.bloom.strength = night ? 0.55 : 0.15;
    c.bloom.threshold = night ? 1.0 : 2.5;
    c.composer.setPixelRatio(dpr);
    c.composer.setSize(width, height);
    if (c.tilt.length) {
      c.tilt[0].uniforms.h.value = TILT / width;
      c.tilt[1].uniforms.v.value = TILT / height;
    }
    get().invalidate();
  }, [get, night, width, height, dpr, ao, lens]);
  useFrame(({ gl, scene, camera }) => {
    if (chain.current) chain.current.composer.render();
    else gl.render(scene, camera);
  }, 1);
  return null;
}
