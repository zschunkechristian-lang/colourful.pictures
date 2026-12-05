// Recalculates vertex normals, weighting each triangle by its corner angle at the
// vertex. The exported normals ripple on tight curves (e.g. the brim of the cap),
// because they depend on how the quads happened to be split into triangles.
//
// Duplicated vertices (UV seams) are smoothed together. Vertices at the same spot
// whose exported normals differ by more than HARD_EDGE stay apart, so intended
// hard edges survive.
import * as THREE from 'three';

const HARD_EDGE = Math.cos(THREE.MathUtils.degToRad(30));

export function smoothNormals(geometry) {
  const position = geometry.attributes.position;
  const exported = geometry.attributes.normal;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const corner = (i) => (index ? index.getX(i) : i);

  // group vertices that should share one normal
  const spots = new Map();
  const groups = Array.from({ length: position.count }, (_, i) => {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((c) => Math.round(c * 1e5)).join();
    const reference = new THREE.Vector3().fromBufferAttribute(exported, i).normalize();
    if (!spots.has(key)) spots.set(key, []);
    const list = spots.get(key);
    let group = list.find((g) => g.reference.dot(reference) > HARD_EDGE);
    if (!group) list.push((group = { reference, sum: new THREE.Vector3() }));
    return group;
  });

  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const face = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let t = 0; t < count; t += 3) {
    for (let k = 0; k < 3; k++) p[k].fromBufferAttribute(position, corner(t + k));
    face.subVectors(p[1], p[0]).cross(a.subVectors(p[2], p[0]));
    if (face.lengthSq() < 1e-20) continue; // collapsed triangle, e.g. at a sphere pole
    face.normalize();
    for (let k = 0; k < 3; k++) {
      a.subVectors(p[(k + 1) % 3], p[k]);
      b.subVectors(p[(k + 2) % 3], p[k]);
      groups[corner(t + k)].sum.addScaledVector(face, a.angleTo(b));
    }
  }

  groups.forEach(({ sum, reference }, i) => {
    const n = sum.lengthSq() > 0 ? a.copy(sum).normalize() : reference;
    exported.setXYZ(i, n.x, n.y, n.z);
  });
  exported.needsUpdate = true;
  return geometry;
}
