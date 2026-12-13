// Render pipeline: scene -> ambient occlusion (GTAO) -> tone mapping.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { LIGHT } from './config.js';

// The scene is rendered on transparency and stays that way: the canvas lies over the
// page, which supplies the background colour. Only the objects are tone mapped.
export const OutputShader = {
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(texel.rgb / max(texel.a, 0.0001), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      gl_FragColor = vec4(gl_FragColor.rgb * texel.a, texel.a); // premultiplied, as the canvas expects
    }`,
};

// Click ripple. Think of the After Effects recipe: a white ring on black, blurred, used as a
// displacement map. The ring is computed directly here: a soft bump that travels outward from the
// click and fades, and whose slope pushes the picture in and out as it passes.
const MAX_RIPPLES = 4;
// reach: how far the ring travels, in canvas heights; width/spread: blur at the start / added by the end;
// ease: how hard the travel slows towards the end; fade: how the strength dies out. Live-editable (debugRipple.js).
export const RIPPLE = { seconds: 6.5, reach: 0.4, width: 0.01, spread: 0.21, strength: 0.05, ease: 4.3, fade: 5.1 };

const RippleShader = {
  uniforms: {
    tDiffuse: { value: null },
    aspect: { value: 1 },
    reach: { value: 0 }, width0: { value: 0 }, spread: { value: 0 }, strength: { value: 0 }, easePow: { value: 1 }, fadePow: { value: 1 }, seconds: { value: 1 },
    ripples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -1, 0)) }, // x, y (uv), age (s; <0 = off)
  },
  vertexShader: OutputShader.vertexShader,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float aspect, reach, width0, spread, strength, easePow, fadePow, seconds;
    uniform vec4 ripples[${MAX_RIPPLES}];
    varying vec2 vUv;
    void main() {
      vec2 offset = vec2(0.0);
      for (int i = 0; i < ${MAX_RIPPLES}; i++) {
        float age = ripples[i].z;
        if (age < 0.0) continue;
        vec2 d = (vUv - ripples[i].xy) * vec2(aspect, 1.0); // height-relative units: rings stay round
        float dist = length(d);
        float t = clamp(age / seconds, 0.0, 1.0);
        float ease = 1.0 - pow(1.0 - t, easePow); // fast out of the click, easing to a stop
        float width = width0 + t * spread; // the blur grows as it travels
        float x = (dist - ease * reach) / width;
        float wave = x * exp(-x * x); // slope of the blurred ring
        float fade = pow(1.0 - t, fadePow) * smoothstep(0.0, 0.03, t); // eases out to nothing at the end
        offset += normalize(d + 1e-6) * wave * fade * strength / vec2(aspect, 1.0);
      }
      gl_FragColor = texture2D(tDiffuse, vUv - offset);
    }`,
};

export function createPipeline(renderer, scene, camera) {
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.autoUpdate = false; // once per frame, not again for the AO pass

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const ao = new GTAOPass(scene, camera);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(ao);
  const distort = new ShaderPass(RippleShader);
  distort.enabled = false; // only while a ripple is travelling
  composer.addPass(distort);
  const output = new ShaderPass(OutputShader);
  composer.addPass(output);

  const starts = []; // performance.now() of each live ripple, newest last
  const slots = distort.uniforms.ripples.value;
  function dropOldest() {
    starts.shift();
    for (let i = 0; i < MAX_RIPPLES - 1; i++) slots[i].copy(slots[i + 1]);
  }

  return {
    setSize(width, height) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
      distort.uniforms.aspect.value = width / height;
    },
    // u, v: 0..1 across the canvas, v up
    ripple(u, v) {
      if (starts.length >= MAX_RIPPLES) dropOldest();
      slots[starts.length].set(u, v, 0, 0);
      starts.push(performance.now());
    },
    get rippling() { return starts.length > 0; },
    apply({ ambientOcclusion }) {
      ao.enabled = ambientOcclusion && LIGHT.aoStrength > 0;
      ao.blendIntensity = LIGHT.aoStrength;
      ao.updateGtaoMaterial({ radius: LIGHT.aoRadius, thickness: 1, distanceExponent: 1, scale: 1, samples: 16 });
    },
    render() {
      const now = performance.now();
      while (starts.length && (now - starts[0]) / 1000 > RIPPLE.seconds) dropOldest();
      slots.forEach((s, i) => { s.z = i < starts.length ? (now - starts[i]) / 1000 : -1; });
      const u = distort.uniforms;
      u.reach.value = RIPPLE.reach; u.width0.value = RIPPLE.width; u.spread.value = RIPPLE.spread;
      u.strength.value = RIPPLE.strength; u.easePow.value = RIPPLE.ease; u.fadePow.value = RIPPLE.fade; u.seconds.value = RIPPLE.seconds;
      distort.enabled = starts.length > 0;
      renderer.shadowMap.needsUpdate = true;
      composer.render();
    },
    dispose() {
      ao.dispose();
      output.dispose();
      composer.dispose();
    },
  };
}
