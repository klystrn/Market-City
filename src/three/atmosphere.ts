import * as THREE from "three";

/*
 * City-wide atmosphere uniforms injected into every lit material: drifting
 * cloud shadows on the sun's light, and the noise that places puddles.
 *
 * One shared uniform object is attached to each program at compile time, so a
 * single write (cover, drift time) reaches every material at once without
 * recompiling. Materials with their own onBeforeCompile (see surface.ts) call
 * `applyAtmosphere` themselves; every other built-in lit material picks it up
 * from the prototype hook installed below.
 */

export const atmosphere = {
  /** Seconds of cloud drift. */
  cloudTime: { value: 0 },
  /** Cloud cover in [0, 1]; 0 turns the cloud term off entirely. */
  cloudCover: { value: 0 },
  /** How much a cloud shadow takes out of direct sunlight, in [0, 1]. */
  cloudDark: { value: 0.5 },
  /** Street wetness in [0, 1]: sheen, then standing water. */
  wetness: { value: 0 },
};

const VERTEX_HEAD = /* glsl */ `
varying vec3 vAtmoWorld;
`;
const VERTEX_BODY = /* glsl */ `
{
  vec4 atmoW = vec4(transformed, 1.0);
#ifdef USE_BATCHING
  atmoW = batchingMatrix * atmoW;
#endif
#ifdef USE_INSTANCING
  atmoW = instanceMatrix * atmoW;
#endif
  vAtmoWorld = (modelMatrix * atmoW).xyz;
}
`;
export const ATMO_FRAGMENT_HEAD = /* glsl */ `
varying vec3 vAtmoWorld;
uniform float cloudTime;
uniform float cloudCover;
uniform float cloudDark;
uniform float wetness;
float atmoHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float atmoNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(atmoHash(i), atmoHash(i + vec2(1.0, 0.0)), u.x),
             mix(atmoHash(i + vec2(0.0, 1.0)), atmoHash(i + vec2(1.0)), u.x), u.y);
}
float atmoFbm(vec2 p) {
  return atmoNoise(p) * 0.55 + atmoNoise(p * 2.07 + 3.7) * 0.3
    + atmoNoise(p * 4.31 + 9.1) * 0.15;
}
float cloudShadow() {
  if (cloudCover <= 0.0) return 1.0;
  vec2 p = vAtmoWorld.xz / 85.0 + vec2(cloudTime * 0.010, cloudTime * 0.004);
  float n = atmoFbm(p);
  float edge = 1.0 - cloudCover;
  return 1.0 - cloudDark * smoothstep(edge - 0.1, edge + 0.1, n);
}
/* 0 = dry, 1 = standing water: wet sheen everywhere first, then puddles
   that spread from the low-noise hollows as wetness rises. */
float puddleAt(vec3 w) {
  if (wetness <= 0.0) return 0.0;
  float n = atmoFbm(w.xz / 6.5);
  float level = 0.78 - wetness * 0.5;
  return smoothstep(level, level + 0.06, n);
}
`;

const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(
  "getDirectionalLightInfo( directionalLight, directLight );",
  "getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= atmoShade;",
);

export function applyAtmosphere(
  shader: THREE.WebGLProgramParametersWithUniforms,
) {
  if (
    !shader.fragmentShader.includes("#include <lights_fragment_begin>") ||
    !shader.vertexShader.includes("#include <project_vertex>")
  )
    return;
  Object.assign(shader.uniforms, atmosphere);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`)
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>\n${VERTEX_BODY}`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${ATMO_FRAGMENT_HEAD}`)
    .replace(
      "#include <lights_fragment_begin>",
      `float atmoShade = cloudShadow();\n${LIGHTS}`,
    );
}

let installed = false;
/* Built-in materials share Material.prototype.onBeforeCompile (an empty
   method) and its default cache key (that method's source), so replacing it
   once reaches every lit material that has no hook of its own. */
export function installAtmosphere() {
  if (installed) return;
  installed = true;
  THREE.Material.prototype.onBeforeCompile = function (shader) {
    applyAtmosphere(shader);
  };
}
