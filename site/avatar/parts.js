// A character part: sits at its rest pose, plus a physical offset that is
// knocked around by impulses and pulled back to zero by damped springs.
import * as THREE from 'three';
import { PARTS } from './config.js';
import { massProperties } from './mass.js';

const tmp = new THREE.Vector3();
const delta = new THREE.Quaternion();

function rotationVector(q, out) {
  const s = q.w < 0 ? -1 : 1;
  out.set(q.x * s, q.y * s, q.z * s);
  const len = out.length();
  return len < 1e-8 ? out.set(0, 0, 0) : out.multiplyScalar((2 * Math.atan2(len, q.w * s)) / len);
}

function applyRotation(q, omega, dt) {
  const speed = omega.length();
  if (speed < 1e-8) return;
  q.premultiply(delta.setFromAxisAngle(tmp.copy(omega).divideScalar(speed), speed * dt)).normalize();
}

export class Part {
  constructor({ name, geometries, material, colliders }, referenceMass) {
    this.name = name;

    const props = geometries.map(massProperties);
    this.mass = props.reduce((s, p) => s + p.volume, 0);
    this.home = new THREE.Vector3();
    props.forEach((p) => this.home.addScaledVector(p.centroid, p.volume / this.mass));
    this.inertia = props.reduce((s, p) => s + p.inertia + p.volume * p.centroid.distanceToSquared(this.home), 0);

    // re-centre mesh and colliders on the centre of mass
    this.object = new THREE.Group();
    for (const g of geometries) {
      g.translate(-this.home.x, -this.home.y, -this.home.z);
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.object.add(mesh);
    }
    this.colliders = colliders;
    colliders.forEach((c) => c.shift(this.home));

    this.referenceMass = referenceMass;
    this.tune();

    this.offset = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.twist = new THREE.Quaternion();
    this.omega = new THREE.Vector3();

    this.position = new THREE.Vector3().copy(this.home);
    this.quaternion = new THREE.Quaternion();
    this.inverse = new THREE.Quaternion();
  }

  // spring constants from PARTS
  tune() {
    const frequency = PARTS.frequency * Math.pow(this.mass / this.referenceMass, -PARTS.massInfluence);
    this.stiffness = frequency * frequency;
    this.damping = 2 * PARTS.dampingRatio * frequency;
    this.angularDamping = 2 * PARTS.rotationDampingRatio * frequency;
  }

  step(dt) {
    this.velocity.addScaledVector(this.offset, -this.stiffness * dt).multiplyScalar(1 / (1 + this.damping * dt));
    this.offset.addScaledVector(this.velocity, dt).clampLength(0, PARTS.maxOffset);

    rotationVector(this.twist, tmp);
    this.omega.addScaledVector(tmp, -this.stiffness * dt).multiplyScalar(1 / (1 + this.angularDamping * dt));
    applyRotation(this.twist, this.omega, dt);

    this.position.copy(this.home).add(this.offset);
    this.quaternion.copy(this.twist);
    this.inverse.copy(this.quaternion).invert();
  }

  // push the part directly, to separate overlapping shapes
  move(shift) {
    this.offset.add(shift);
    this.position.add(shift);
  }

  // `impulse` acts on the part at `arm` (relative to its centre of mass, world axes)
  applyImpulse(impulse, arm) {
    this.velocity.addScaledVector(impulse, 1 / this.mass);
    this.omega.addScaledVector(tmp.crossVectors(arm, impulse), 1 / this.inertia);
  }

  sync() {
    this.object.position.copy(this.position);
    this.object.quaternion.copy(this.quaternion);
  }
}
