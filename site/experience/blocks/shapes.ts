// The shapes the block is built from. To add one, append an entry to SHAPES: any BufferGeometry
// that fits inside the unit cell (1 x 1 x 1, centred on the origin) with normals will do.
//
// Every shape spans the full cell in height (y) and depth (z). It may be narrower than the cell
// in x (the half shapes are). Each instance is then turned in 90 degree steps.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type Shape = {
  name: string;
  /** How often it turns up relative to the others. */
  weight: number;
  geometry: () => THREE.BufferGeometry;
};

const R = 0.5; // half a cell
const SEG = 40;

/** Extrudes a 2D outline (drawn in the -0.5..0.5 square) through the full depth of the cell. */
function extrude(points: [number, number][]) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -R);
}

export const SHAPES: Shape[] = [
  { name: "cube", weight: 3, geometry: () => new THREE.BoxGeometry(1, 1, 1) },
  { name: "cylinder", weight: 3, geometry: () => new THREE.CylinderGeometry(R, R, 1, SEG) },
  { name: "cone", weight: 2, geometry: () => new THREE.ConeGeometry(R, 1, SEG) },
  { name: "sphere", weight: 1, geometry: () => new THREE.SphereGeometry(R, SEG, SEG / 2) },
  {
    name: "pyramid",
    weight: 1.5,
    // a four-sided cone, turned so its base lines up with the cell
    geometry: () => new THREE.ConeGeometry(R * Math.SQRT2, 1, 4).rotateY(Math.PI / 4).toNonIndexed(),
  },
  { name: "prism", weight: 1.5, geometry: () => extrude([[-R, -R], [R, -R], [0, R]]) },
  { name: "wedge", weight: 1, geometry: () => extrude([[-R, -R], [R, -R], [-R, R]]) },
  {
    name: "plus",
    weight: 1,
    geometry: () => {
      const a = 1 / 6; // half the arm width
      return extrude([[-a, -R], [a, -R], [a, -a], [R, -a], [R, a], [a, a], [a, R], [-a, R], [-a, a], [-R, a], [-R, -a], [-a, -a]]);
    },
  },
  {
    name: "half-cylinder",
    weight: 1.5,
    geometry: () => {
      const curve = new THREE.CylinderGeometry(R, R, 1, SEG / 2, 1, false, 0, Math.PI).toNonIndexed();
      const face = new THREE.PlaneGeometry(1, 1).rotateY(-Math.PI / 2).toNonIndexed(); // closes the cut
      return mergeGeometries([curve, face]).rotateX(Math.PI / 2);
    },
  },
  {
    name: "bowl",
    weight: 1,
    geometry: () => {
      const dome = new THREE.SphereGeometry(R, SEG, SEG / 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).toNonIndexed();
      const lid = new THREE.CircleGeometry(R, SEG).rotateX(-Math.PI / 2).toNonIndexed();
      return mergeGeometries([dome, lid]);
    },
  },
];
