// Starting materials not taken from the model, plus the lighting.
import * as THREE from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { LIGHT } from './config.js';
import { createMaterial } from './materials.js';

const standard = (color, roughness = 0.6) =>
  new THREE.MeshStandardMaterial({ color, roughness });

export const MATERIALS = {
  frame: standard(0x6b3a12, 0.25),
  swarm: [[0xf25f4c, 0.4], [0xfff3d6, 0.5], [0x3c3fc0, 0.4], [0xf5a623, 0.4]]
    .map(([color, roughness]) => createMaterial(standard(color, roughness))),
};

// An HDRI cannot cast shadows by itself, so one directional light does that.
const SHADOW_AREA = 4.5; // half size of the region that receives shadows
const SHADOW_TARGET = new THREE.Vector3(0, -0.5, 0);

export function addKeyLight(renderer, scene) {
  const keyLight = new THREE.DirectionalLight(0xffffff);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // the variant that supports a blur radius

  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0003;
  keyLight.shadow.normalBias = 0.02;
  Object.assign(keyLight.shadow.camera, {
    left: -SHADOW_AREA, right: SHADOW_AREA, top: SHADOW_AREA, bottom: -SHADOW_AREA, near: 1, far: 20,
  });
  keyLight.target.position.copy(SHADOW_TARGET);
  scene.add(keyLight, keyLight.target);
  return keyLight;
}

// The HDRI that lights the scene; it is not visible itself.
export async function loadEnvironment() {
  const texture = await new EXRLoader().loadAsync(LIGHT.hdri);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

const TONE_MAPPINGS = [THREE.NoToneMapping, THREE.NeutralToneMapping, THREE.AgXToneMapping, THREE.ACESFilmicToneMapping];

export function applyLighting(renderer, scene, keyLight) {
  renderer.toneMapping = TONE_MAPPINGS[LIGHT.toneMapping];
  renderer.toneMappingExposure = LIGHT.exposure;
  scene.environmentIntensity = LIGHT.intensity;
  scene.environmentRotation.y = THREE.MathUtils.degToRad(LIGHT.rotation);

  keyLight.intensity = LIGHT.keyIntensity;
  keyLight.shadow.radius = LIGHT.shadowSoftness;
  const polar = THREE.MathUtils.degToRad(90 - LIGHT.keyElevation);
  const azimuth = THREE.MathUtils.degToRad(LIGHT.keyAzimuth);
  keyLight.position.setFromSphericalCoords(10, polar, azimuth).add(SHADOW_TARGET);
}
