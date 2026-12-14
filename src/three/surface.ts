import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { applyAtmosphere } from "./atmosphere";

/**
 * Surface detail for the city's flat-shaded batches, from the Higgsfield
 * texture plates in /public/textures.
 *
 * The plates are projected triplanar from each instance's scaled local space
 * (plus its position, so stacked pieces line up), so a texture keeps its real
 * size on boxes of any proportion without per-instance UVs. Each texture is
 * divided by its own mean brightness before it multiplies the diffuse colour:
 * a building's average colour stays exactly the instance colour, so the
 * performance encoding (green/red) is unchanged. The plates themselves are
 * desaturated for the same reason.
 */

export type SurfaceName =
  | "facade-glass"
  | "facade-concrete"
  | "facade-panel"
  | "roof"
  | "asphalt"
  | "water"
  | "grass"
  | "pavement"
  | "render"
  | "ground"
  | "snow";

interface SurfaceSpec {
  /** Plate file in /public/textures, when it differs from the surface name. */
  file?: string;
  /** Mean linear brightness of the plate, measured offline. */
  mean: number;
  /** Texture repeats per world unit. */
  scale: number;
  /** 0 = flat colour, 1 = full texture contrast. */
  strength: number;
  /** Lit-window plate added as emission after the close. */
  night?: string;
  /** Relief from the plate's own brightness on upward faces (water ripple). */
  bump?: number;
  /** Takes rain: wet sheen, then puddles, on upward faces. */
  wet?: boolean;
}

const SURFACES: Record<SurfaceName, SurfaceSpec> = {
  "facade-glass": {
    mean: 0.2282,
    scale: 0.25,
    strength: 0.85,
    night: "facade-glass-night",
  },
  "facade-concrete": { mean: 0.3956, scale: 0.16, strength: 0.5 },
  // Precast panels with joints but no windows: block buildings model their
  // own windows, so their walls take surface grain only.
  "facade-panel": { mean: 0.4242, scale: 0.17, strength: 0.45 },
  roof: { mean: 0.3799, scale: 0.33, strength: 0.7, wet: true },
  asphalt: { mean: 0.074, scale: 0.25, strength: 0.85, wet: true },
  water: { mean: 0.1215, scale: 0.05, strength: 0.6, bump: 18 },
  grass: { mean: 0.0956, scale: 0.12, strength: 0.6 },
  pavement: {
    file: "roof",
    mean: 0.3799,
    scale: 0.09,
    strength: 0.3,
    wet: true,
  },
  // Weathered render on ordinary buildings: the same grain, a touch stronger.
  render: { file: "roof", mean: 0.3799, scale: 0.14, strength: 0.38 },
  // Open land: pavement grain, but rain does not pool on it.
  ground: { file: "roof", mean: 0.3799, scale: 0.09, strength: 0.3 },
  // Winter ground: packed snow with drifts and tyre tracks.
  snow: { mean: 0.6786, scale: 0.06, strength: 0.55 },
};

const cache = new Map<string, THREE.Texture>();
const waiting = new Set<() => void>();

function texture(name: string) {
  let t = cache.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(
      `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/textures/${name}.webp`,
      () => waiting.forEach((f) => f()),
    );
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    cache.set(name, t);
  }
  return t;
}

const VERTEX_HEAD = /* glsl */ `
varying vec3 vSurfPos;
varying vec3 vSurfNormal;
`;
const VERTEX_BODY = /* glsl */ `
#ifdef USE_INSTANCING
  mat4 surfM = modelMatrix * instanceMatrix;
#else
  mat4 surfM = modelMatrix;
#endif
  vec3 surfScale = vec3(length(surfM[0].xyz), length(surfM[1].xyz), length(surfM[2].xyz));
  vSurfPos = position * surfScale + surfM[3].xyz;
  vSurfNormal = normal;
`;
const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vSurfPos;
varying vec3 vSurfNormal;
uniform sampler2D surfMap;
uniform float surfScale;
uniform float surfStrength;
uniform float surfMean;
uniform float surfBump;
#ifdef SURF_NIGHT
uniform sampler2D surfNight;
uniform float surfNightAmount;
#endif
vec3 surfSample(sampler2D map, vec3 w) {
  vec3 p = vSurfPos * surfScale;
  return texture2D(map, p.zy).rgb * w.x
    + texture2D(map, p.xz).rgb * w.y
    + texture2D(map, p.xy).rgb * w.z;
}
`;

type Uniforms = Record<string, { value: unknown }>;
const uniformCache = new Map<SurfaceName, Uniforms>();

/* One uniform set per surface, shared by every material that uses it: the
   night fade is city-wide, so one write updates every batch at once. */
function uniformsFor(name: SurfaceName): Uniforms {
  let u = uniformCache.get(name);
  if (!u) {
    const spec = SURFACES[name];
    u = {
      surfMap: { value: texture(spec.file ?? name) },
      surfScale: { value: spec.scale },
      surfStrength: { value: spec.strength },
      surfMean: { value: spec.mean },
      surfNight: { value: spec.night ? texture(spec.night) : null },
      surfNightAmount: { value: 0 },
      surfBump: { value: spec.bump ?? 0 },
    };
    uniformCache.set(name, u);
  }
  return u;
}

function setNight(name: SurfaceName, amount: number) {
  uniformsFor(name).surfNightAmount.value = amount;
}

/**
 * Material props that add a surface plate to a meshStandardMaterial:
 * spread the result onto the material element. `night` (0..1) fades in the
 * lit-window plate where the surface has one.
 */
export function useSurface(name: SurfaceName | null, night = 0) {
  const { invalidate } = useThree();
  const spec = name ? SURFACES[name] : null;
  useEffect(() => {
    waiting.add(invalidate);
    return () => {
      waiting.delete(invalidate);
    };
  }, [invalidate]);
  const uniforms = name ? uniformsFor(name) : null;
  useEffect(() => {
    if (!name) return;
    setNight(name, night);
    invalidate();
  }, [name, night, invalidate]);
  return useMemo(
    () =>
      !spec || !uniforms
        ? {}
        : {
            customProgramCacheKey: () => `surface-${name}`,
            onBeforeCompile: (
              shader: THREE.WebGLProgramParametersWithUniforms,
            ) => {
              applyAtmosphere(shader);
              Object.assign(shader.uniforms, uniforms);
              if (spec.night)
                shader.defines = { ...shader.defines, SURF_NIGHT: "" };
              if (spec.bump)
                shader.defines = { ...shader.defines, SURF_BUMP: "" };
              if (spec.wet)
                shader.defines = { ...shader.defines, SURF_WET: "" };
              shader.vertexShader = shader.vertexShader
                .replace(
                  "#include <common>",
                  `#include <common>\n${VERTEX_HEAD}`,
                )
                .replace(
                  "#include <worldpos_vertex>",
                  `#include <worldpos_vertex>\n${VERTEX_BODY}`,
                );
              shader.fragmentShader = shader.fragmentShader
                .replace(
                  "#include <common>",
                  `#include <common>\n${FRAGMENT_HEAD}`,
                )
                .replace(
                  "#include <map_fragment>",
                  /* glsl */ `#include <map_fragment>
  vec3 surfW = pow(abs(normalize(vSurfNormal)), vec3(4.0));
  surfW /= surfW.x + surfW.y + surfW.z;
  vec3 surfTex = min(surfSample(surfMap, surfW) / surfMean, vec3(2.2));
  diffuseColor.rgb *= mix(vec3(1.0), surfTex, surfStrength);`,
                )
                .replace(
                  "#include <roughnessmap_fragment>",
                  /* glsl */ `#include <roughnessmap_fragment>
#ifdef SURF_WET
  // Rain darkens and glosses every upward face, then pools in hollows
  // into mirror-flat puddles that pick up the sky and the city's lights.
  float surfUp = smoothstep(0.6, 0.95, surfW.y);
  float surfDamp = wetness * surfUp;
  float surfPool = puddleAt(vSurfPos) * surfUp;
  diffuseColor.rgb *= 1.0 - 0.3 * surfDamp - 0.3 * surfPool;
  roughnessFactor = mix(roughnessFactor, 0.32, surfDamp);
  roughnessFactor = mix(roughnessFactor, 0.03, surfPool);
#endif`,
                )
                .replace(
                  "#include <normal_fragment_maps>",
                  /* glsl */ `#include <normal_fragment_maps>
#ifdef SURF_BUMP
  {
    // Height from the plate's brightness, differenced in texture space; it
    // tilts only upward faces, which is all water has.
    vec2 q = (vSurfPos * surfScale).xz;
    const float e = 0.004;
    float h0 = dot(texture2D(surfMap, q).rgb, vec3(0.3333));
    float hx = dot(texture2D(surfMap, q + vec2(e, 0.0)).rgb, vec3(0.3333));
    float hz = dot(texture2D(surfMap, q + vec2(0.0, e)).rgb, vec3(0.3333));
    vec3 wn = normalize(vec3(-(hx - h0) * surfBump, 1.0, -(hz - h0) * surfBump));
    normal = normalize(mix(normal, normalize((viewMatrix * vec4(wn, 0.0)).xyz), surfW.y));
  }
#endif`,
                )
                .replace(
                  "#include <emissivemap_fragment>",
                  /* glsl */ `#include <emissivemap_fragment>
#ifdef SURF_NIGHT
  totalEmissiveRadiance += surfSample(surfNight, surfW) * surfNightAmount * (1.0 - surfW.y);
#endif`,
                );
            },
          },
    [name, spec, uniforms],
  );
}
