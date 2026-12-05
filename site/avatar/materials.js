// Every material is a MeshPhysicalMaterial with two extras that Three.js lacks:
// a procedural two-tone pattern and a fake edge scattering.
// Its starting values come from the source material (the glTF export or a stand-in).
import * as THREE from 'three';

const EXTRA_DEFAULTS = {
  scatterColor: '#ff6a3d',
  scatter: 0,
  patternColor: '#1a0a02',
  patternAmount: 0,
  patternScale: 6,
  patternBalance: 0.5,
  patternTransparency: 0,
};

const NOISE = /* glsl */`
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise3(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
          mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
          mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

function addExtras(material) {
  const uniforms = {
    scatterColor: { value: new THREE.Color() },
    scatter: { value: 0 },
    patternColor: { value: new THREE.Color() },
    patternAmount: { value: 0 },
    patternScale: { value: 6 },
    patternBalance: { value: 0.5 },
    patternTransparency: { value: 0 },
  };
  material.userData.uniforms = uniforms;
  material.customProgramCacheKey = () => 'extras';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObjectPosition;
        attribute vec3 patternOffset; // zero for meshes that have none`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vObjectPosition = position + patternOffset;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObjectPosition;
        uniform vec3 scatterColor, patternColor;
        uniform float scatter, patternAmount, patternScale, patternBalance, patternTransparency;
        ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vObjectPosition * patternScale;
          float n = 0.7 * noise3(p) + 0.3 * noise3(p * 2.3);
          float edge = 1.0 - patternBalance;
          float mask = patternAmount * smoothstep(edge - 0.06, edge + 0.06, n);
          diffuseColor.rgb = mix(diffuseColor.rgb, patternColor, mask);
          diffuseColor.a = mix(diffuseColor.a, 1.0 - patternTransparency, mask);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 toCamera = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
          float rim = 1.0 - saturate(dot(normal, toCamera));
          totalEmissiveRadiance += scatterColor * diffuseColor.rgb * scatter * rim * rim;
        }`)
      // See-through surfaces fade their body colour only; reflections and highlights
      // stay at full strength, as on glass or resin. (Output is premultiplied by alpha.)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        #ifndef OPAQUE
        {
          vec3 reflected = max(outgoingLight - totalDiffuse, 0.0);
          float cover = clamp(diffuseColor.a + dot(reflected, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
          gl_FragColor = vec4((totalDiffuse * diffuseColor.a + reflected) / max(cover, 0.0001), cover);
        }
        #endif`);
  };
}

function toPhysical(source) {
  if (source.isMeshPhysicalMaterial) return source.clone();
  const material = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(material, source);
  material.defines = { STANDARD: '', PHYSICAL: '' };
  return material;
}

// `settings` override what the source material has: any MeshPhysicalMaterial property,
// `transparency`, or one of the extras above. Colours are '#rrggbb' strings.
export function createMaterial(source, settings = {}) {
  const material = toPhysical(source);
  addExtras(material);
  material.premultipliedAlpha = true;

  const { transparency = 1 - material.opacity, ...values } = { ...EXTRA_DEFAULTS, ...settings };
  material.opacity = 1 - transparency;
  material.transparent = transparency > 0 || (values.patternAmount > 0 && values.patternTransparency > 0);
  for (const [name, value] of Object.entries(values)) {
    const target = name in EXTRA_DEFAULTS ? material.userData.uniforms[name] : material;
    const property = name in EXTRA_DEFAULTS ? 'value' : name;
    if (typeof value === 'string') target[property].set(value);
    else target[property] = value;
  }
  return material;
}
