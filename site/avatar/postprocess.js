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

export function createPipeline(renderer, scene, camera) {
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.autoUpdate = false; // once per frame, not again for the AO pass

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const ao = new GTAOPass(scene, camera);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(ao);
  const output = new ShaderPass(OutputShader);
  composer.addPass(output);

  return {
    setSize(width, height) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
    },
    apply({ ambientOcclusion }) {
      ao.enabled = ambientOcclusion && LIGHT.aoStrength > 0;
      ao.blendIntensity = LIGHT.aoStrength;
      ao.updateGtaoMaterial({ radius: LIGHT.aoRadius, thickness: 1, distanceExponent: 1, scale: 1, samples: 16 });
    },
    render() {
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
