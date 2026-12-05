// Loads the character from the glTF export and adds collision shapes to its parts.
// Mass, centre of mass and inertia are derived from the meshes (they must be closed).
// Animations in the file are ignored.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MATERIALS } from './look.js';
import { createMaterial } from './materials.js';
import { MATERIAL_DEFAULTS } from './materialDefaults.js';
import { smoothNormals } from './normals.js';
import { sphere, capsule, torus, dome } from './colliders.js';

const MODEL = '/avatar/avatar.glb';

export const HEAD_CENTER = new THREE.Vector3(0, 0, 0);

// Colliders are written in each object's own coordinates, as measured on the mesh.
// `at` converts a point and `along` a direction into scene coordinates.
const COLLIDERS = {
  head: ({ at }) => [sphere(at(0, 0, 0), 0.948)],

  // The body leans: its axis moves back by 0.143 per unit going down.
  body: ({ at, along }) => {
    const axis = (y) => at(0, y, -0.51 + (y + 3) * 0.143);
    return [
      capsule(axis(-3.1), axis(-6), 1.5),          // trunk and rounded shoulders
      capsule(axis(-2), axis(-2.5), 0.67),         // neck
      torus(axis(-1.5), along(0, 1, 0.143), 0.5, 0.16), // rim
    ];
  },

  cap: ({ at, along }) => {
    const brim = (x, z) => at(x, 0.053, z);
    const outline = [[-0.9, 0.7], [-0.8, 1.15], [-0.52, 1.46], [0, 1.6], [0.52, 1.46], [0.8, 1.15], [0.9, 0.7]];
    return [
      dome(at(0, 0, 0), along(0, 1, 0), 1.0, Math.PI / 2, 0.1),
      ...outline.slice(1).map((p, i) => capsule(brim(...outline[i]), brim(...p), 0.08)),
      capsule(brim(-0.6, 1.15), brim(0.6, 1.15), 0.08),
      capsule(brim(-0.35, 1.36), brim(0.35, 1.36), 0.08),
    ];
  },

  lens_left: lensColliders,
  lens_Right: lensColliders,
};

function lensColliders({ at, along }) {
  return [torus(at(0, 0, 0), along(0, 0, 1), 0.327, 0.097)];
}

// Material per part: the key into MATERIAL_DEFAULTS. Both lenses share one.
const MATERIAL_SLOTS = {
  head: 'head',
  body: 'body',
  cap: 'cap',
  lens_left: 'glasses',
  lens_Right: 'glasses',
};

// The tortoiseshell did not survive the export, so the lenses start from a stand-in.
const MATERIAL_OVERRIDES = { lens_left: MATERIALS.frame, lens_Right: MATERIALS.frame };

// Both lenses share a material; this shifts where a lens samples the pattern.
const PATTERN_OFFSETS = { lens_Right: [3.7, 1.9, 5.3] };

function withPatternOffset(geometry, offset) {
  if (!offset) return geometry;
  const count = geometry.attributes.position.count;
  const values = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) values.set(offset, i * 3);
  return geometry.setAttribute('patternOffset', new THREE.BufferAttribute(values, 3));
}

export async function loadCharacter() {
  const gltf = await new GLTFLoader().loadAsync(MODEL);
  gltf.scene.updateMatrixWorld(true);
  const materials = {};

  return Object.entries(COLLIDERS).map(([name, colliders]) => {
    const node = gltf.scene.getObjectByName(name);
    if (!node?.isMesh) throw new Error(`${MODEL}: no mesh named "${name}"`);
    const at = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(node.matrixWorld).toArray();
    const along = (x, y, z) => new THREE.Vector3(x, y, z).transformDirection(node.matrixWorld).toArray();
    return {
      name,
      material: (materials[MATERIAL_SLOTS[name]] ??= createMaterial(
        MATERIAL_OVERRIDES[name] ?? node.material, MATERIAL_DEFAULTS[MATERIAL_SLOTS[name]])),
      geometries: [withPatternOffset(
        smoothNormals(node.geometry.clone().applyMatrix4(node.matrixWorld)), PATTERN_OFFSETS[name])],
      colliders: colliders({ at, along }),
    };
  });
}
