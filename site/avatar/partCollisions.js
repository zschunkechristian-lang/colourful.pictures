// Collisions between character parts. Each part's colliders are sampled with small
// "probe" spheres; the lighter part's probes are tested against the heavier part's
// exact colliders. Overlap that already exists in the rest pose is tolerated.
import * as THREE from 'three';
import { PARTS } from './config.js';

const world = new THREE.Vector3(), local = new THREE.Vector3(), core = new THREE.Vector3();
const normal = new THREE.Vector3(), contact = new THREE.Vector3();
const armA = new THREE.Vector3(), armB = new THREE.Vector3(), cross = new THREE.Vector3();
const relative = new THREE.Vector3(), other = new THREE.Vector3(), impulse = new THREE.Vector3();

// Depth of a probe (given in world space) inside a collider of part b.
// Leaves the collider's closest point in `core` and the probe centre in `local`.
function depth(point, radius, b, collider) {
  local.subVectors(point, b.position).applyQuaternion(b.inverse);
  collider.closest(local, core);
  return collider.radius + radius - local.distanceTo(core);
}

export function createPartCollisions(parts) {
  const sorted = [...parts].sort((x, y) => x.mass - y.mass);
  const pairs = [];

  sorted.forEach((a, i) => {
    const probes = a.colliders.flatMap((c) => c.probes());
    for (const b of sorted.slice(i + 1)) {
      const tests = [];
      for (const probe of probes) {
        for (const collider of b.colliders) {
          world.copy(probe.center).add(a.home);
          const rest = Math.max(0, depth(world, probe.radius, b, collider));
          tests.push({ probe, collider, rest });
        }
      }
      pairs.push({ a, b, tests });
    }
  });

  // resolves the deepest contact of every pair; at 240 steps/s that converges quickly
  return function collideParts() {
    for (const { a, b, tests } of pairs) {
      let deepest = null, overlap = 0;
      for (const test of tests) {
        world.copy(test.probe.center).applyQuaternion(a.quaternion).add(a.position);
        const d = depth(world, test.probe.radius, b, test.collider) - test.rest;
        if (d > overlap) { overlap = d; deepest = test; }
      }
      if (deepest) resolve(a, b, deepest, overlap);
    }
  };
}

function resolve(a, b, { probe, collider }, overlap) {
  world.copy(probe.center).applyQuaternion(a.quaternion).add(a.position);
  depth(world, probe.radius, b, collider);
  normal.subVectors(local, core);
  if (normal.lengthSq() < 1e-12) return;
  normal.normalize().applyQuaternion(b.quaternion); // points from b towards a

  contact.copy(core).applyQuaternion(b.quaternion).add(b.position).addScaledVector(normal, collider.radius);
  armA.subVectors(contact, a.position);
  armB.subVectors(contact, b.position);

  const wa = 1 / a.mass, wb = 1 / b.mass;
  const shareA = wa / (wa + wb);
  a.move(impulse.copy(normal).multiplyScalar(overlap * shareA));
  b.move(impulse.copy(normal).multiplyScalar(-overlap * (1 - shareA)));

  relative.crossVectors(a.omega, armA).add(a.velocity);
  relative.sub(other.crossVectors(b.omega, armB).add(b.velocity));
  const approach = relative.dot(normal);
  if (approach >= 0) return;

  const angular = cross.crossVectors(armA, normal).lengthSq() / a.inertia
    + cross.crossVectors(armB, normal).lengthSq() / b.inertia;
  const j = (-(1 + PARTS.restitution) * approach) / (wa + wb + angular);
  a.applyImpulse(impulse.copy(normal).multiplyScalar(j), armA);
  b.applyImpulse(impulse.copy(normal).multiplyScalar(-j), armB);
}
