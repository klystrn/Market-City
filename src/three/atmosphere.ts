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

/* Three octaves of periodic value noise, baked once into a 128² tiling
   texture with a period of 8 cells. */
function bakeNoise() {
  const size = 128,
    period = 8;
  const lattice = (octave: number) => {
    const n = period << octave;
    let seed = 1 + octave * 7919;
    return Array.from({ length: n * n }, () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    });
  };
  const octaves = [0, 1, 2].map(lattice);
  const weights = [0.55, 0.3, 0.15];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let v = 0;
      octaves.forEach((grid, o) => {
        const n = period << o;
        const fx = (x / size) * n,
          fy = (y / size) * n;
        const ix = Math.floor(fx),
          iy = Math.floor(fy);
        const tx = fx - ix,
          ty = fy - iy;
        const sx = tx * tx * (3 - 2 * tx),
          sy = ty * ty * (3 - 2 * ty);
        const at = (i: number, j: number) => grid[(j % n) * n + (i % n)];
        const a = at(ix, iy),
          b = at(ix + 1, iy),
          c = at(ix, iy + 1),
          d = at(ix + 1, iy + 1);
        v +=
          weights[o] *
          (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      });
      const k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = Math.round(v * 255);
      data[k + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export const atmosphere = {
  /** Seconds of cloud drift. */
  cloudTime: { value: 0 },
  /** Cloud cover in [0, 1]; 0 turns the cloud term off entirely. */
  cloudCover: { value: 0 },
  /** How much a cloud shadow takes out of direct sunlight, in [0, 1]. */
  cloudDark: { value: 0.5 },
  /** Street wetness in [0, 1]: sheen, then standing water. */
  wetness: { value: 0 },
  atmoNoise: { value: bakeNoise() },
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
uniform sampler2D atmoNoise;
/* Tiling fractal noise baked into a texture (see bakeNoise): one fetch per
   pixel instead of evaluating three octaves of value noise in every lit
   fragment. The texture spans 8 noise cells. */
float atmoFbm(vec2 p) {
  return texture2D(atmoNoise, p / 8.0).r;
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
