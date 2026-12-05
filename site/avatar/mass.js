// Volume, centre of mass and rotational inertia from closed (watertight) triangle meshes.
import * as THREE from 'three';

export function massProperties(geometry) {
  const pos = geometry.attributes.position;
  const index = geometry.index;
  const count = index ? index.count : pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const first = new THREE.Vector3();
  let volume = 0, second = 0;

  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(pos, index ? index.getX(i) : i);
    b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1);
    c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2);
    // signed volume of the tetrahedron (origin, a, b, c)
    const v = a.dot(new THREE.Vector3().crossVectors(b, c)) / 6;
    volume += v;
    first.x += v * (a.x + b.x + c.x) / 4;
    first.y += v * (a.y + b.y + c.y) / 4;
    first.z += v * (a.z + b.z + c.z) / 4;
    second += v / 10 * (a.lengthSq() + b.lengthSq() + c.lengthSq() + a.dot(b) + a.dot(c) + b.dot(c));
  }

  const centroid = first.divideScalar(volume);
  // integral of r² about the centroid; a solid's average moment of inertia is 2/3 of it
  const r2 = second - volume * centroid.lengthSq();
  const sign = Math.sign(volume); // inward-facing normals flip every term
  return { volume: volume * sign, centroid, inertia: (2 / 3) * r2 * sign };
}
