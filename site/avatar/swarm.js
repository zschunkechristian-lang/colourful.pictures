// The swarm: underdamped springs towards the cursor point (so they overshoot),
// colliding with each other and with the character.
import * as THREE from 'three';
import { SWARM } from './config.js';
import { MATERIALS } from './look.js';
import { massProperties } from './mass.js';

const random = (min, max) => min + Math.random() * (max - min);
const randomVector = () => new THREE.Vector3().randomDirection().multiplyScalar(Math.random());

// Placeholder shapes, each with bounding radius 1 (collision uses a sphere).
const SHAPES = [
  new THREE.SphereGeometry(0.85, 20, 14),
  new THREE.BoxGeometry(1.2, 1.2, 1.2),
  new THREE.IcosahedronGeometry(1, 0),
  new THREE.TorusGeometry(0.7, 0.3, 12, 28),
  new THREE.ConeGeometry(0.8, 1.5, 24),
];

const local = new THREE.Vector3(), core = new THREE.Vector3(), normal = new THREE.Vector3();
const arm = new THREE.Vector3(), relative = new THREE.Vector3(), impulse = new THREE.Vector3();
const armCross = new THREE.Vector3();

const SHAPE_VOLUMES = SHAPES.map((g) => massProperties(g).volume);

// values at speed = 1
const MAX_SPEED = 6.5;
const WANDER_SPEED = 0.85;
const GROW_SECONDS = 0.45; // a new shape grows from nothing to full size in this time, easing out

export class Swarm {
  // `count`: shapes to start with; `persistent`: they stay after the cursor leaves ('click' mode)
  constructor(scene, { count = 0, persistent = false } = {}) {
    this.scene = scene;
    this.active = false;     // anything on screen
    this.following = false;  // cursor is inside the window
    this.target = new THREE.Vector3();
    this.items = [];
    this.clock = 0;          // seconds of drawn time, for the grow-in
    this.count = count;
    this.persistent = persistent;
    this.view = { x: 4, y: 3, center: { x: 0, y: 0 } }; // visible area: half size and centre
    this.refresh();
  }

  createItem(i) {
    const mesh = new THREE.Mesh(SHAPES[0], MATERIALS.swarm[i % MATERIALS.swarm.length]);
    mesh.visible = false;
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    return {
      mesh,
      // fixed random values, so moving a slider rescales objects instead of reshuffling them
      sizeSeed: random(-1, 1),
      pullSeed: random(-1, 1),
      dampingSeed: random(-1, 1),
      birth: -Infinity,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      aim: randomVector(),
      phase: random(0, Math.PI * 2),
      spin: randomVector().multiplyScalar(2.5),
    };
  }

  // Creates the objects and sizes them from SWARM.
  refresh() {
    while (this.items.length > this.count) this.scene.remove(this.items.pop().mesh);
    while (this.items.length < this.count) {
      const s = this.createItem(this.items.length);
      this.items.push(s);
      // added while the swarm is out: fly in from beyond the edge
      if (this.following) {
        s.position.randomDirection().setZ(0).setLength(this.view.x + 1).add(this.target);
        s.mesh.visible = true;
      }
    }

    const speed = SWARM.speed;
    this.items.forEach((s, i) => {
      const shape = i % SWARM.shapes;
      const size = SWARM.size * (1 + SWARM.sizeVariation * s.sizeSeed);
      // logarithmic spread, so weak followers are as common as eager ones
      const pull = SWARM.attraction * SWARM.attractionVariation ** s.pullSeed;
      s.mesh.geometry = SHAPES[shape];
      s.mesh.scale.setScalar(size);
      s.size = size;
      s.radius = size * 0.9;
      s.mass = SHAPE_VOLUMES[shape] * size ** 3 * SWARM.density;
      s.pull = pull * speed * speed;
      s.drag = 2 * SWARM.damping * (1 + 0.35 * s.dampingSeed) * Math.sqrt(pull) * speed;
    });
  }

  // Experiment: one more shape, born at `point`. Returns false at the cap.
  add(point, max = 138) {
    if (this.count >= max) return false;
    this.count++;
    this.refresh();
    const s = this.items[this.items.length - 1];
    s.position.copy(point).add(randomVector().multiplyScalar(0.3));
    s.velocity.copy(randomVector()).multiplyScalar(2 * SWARM.speed);
    s.mesh.visible = true;
    s.birth = this.clock;
    s.mesh.scale.setScalar(0);
    this.active = true;
    return true;
  }

  // Cursor entered: bring the swarm in from just beyond the entry point.
  enter(point, outward) {
    this.target.copy(point);
    this.following = true;
    this.active = true;
    for (const s of this.items) {
      if (s.mesh.visible) continue; // still on screen: just turns around
      s.position.copy(point).addScaledVector(outward, random(0.8, 5)).add(randomVector().multiplyScalar(1.2));
      s.velocity.copy(outward).multiplyScalar(-random(0.5, 2) * SWARM.speed);
      s.mesh.visible = true;
    }
  }

  // Cursor left: the swarm chases it out of the picture.
  leave(outward, distance) {
    this.following = false;
    if (!this.persistent) this.target.addScaledVector(outward, distance);
  }

  step(parts, time, dt) {
    if (!this.active) return;
    let gone = true;

    for (const s of this.items) {
      if (!s.mesh.visible) continue;
      const wobble = time * WANDER_SPEED * SWARM.speed + s.phase;
      relative.copy(s.aim).multiplyScalar(SWARM.wander);
      relative.x += Math.sin(wobble) * SWARM.wander * 0.5;
      relative.z += Math.cos(wobble) * SWARM.wander;
      relative.add(this.target).sub(s.position);
      s.velocity.addScaledVector(relative, s.pull * dt).multiplyScalar(1 / (1 + s.drag * dt));
      s.velocity.clampLength(0, MAX_SPEED * SWARM.speed);
      s.position.addScaledVector(s.velocity, dt);
      // after the cursor has left, each object disappears once it is off screen
      const outside = Math.abs(s.position.x - this.view.center.x) > this.view.x + 0.5
        || Math.abs(s.position.y - this.view.center.y) > this.view.y + 0.5;
      if (!this.following && outside && !this.persistent) s.mesh.visible = false;
      else gone = false;
    }

    this.collideSelf();
    for (const s of this.items) {
      if (!s.mesh.visible) continue;
      for (const part of parts) this.collidePart(s, part);
    }

    if (!this.following && gone && !this.persistent) this.active = false;
  }

  collideSelf() {
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (!a.mesh.visible || !b.mesh.visible) continue;
        const reach = a.radius + b.radius;
        const d2 = a.position.distanceToSquared(b.position);
        if (d2 >= reach * reach || d2 < 1e-10) continue;
        const d = Math.sqrt(d2);
        normal.subVectors(b.position, a.position).divideScalar(d);
        const wa = 1 / a.mass, wb = 1 / b.mass;
        const push = (reach - d) / (wa + wb);
        a.position.addScaledVector(normal, -push * wa);
        b.position.addScaledVector(normal, push * wb);
        const approach = relative.subVectors(b.velocity, a.velocity).dot(normal);
        if (approach >= 0) continue;
        const j2 = (-(1 + SWARM.restitution) * approach) / (wa + wb);
        a.velocity.addScaledVector(normal, -j2 * wa);
        b.velocity.addScaledVector(normal, j2 * wb);
      }
    }
  }

  collidePart(s, part) {
    for (const collider of part.colliders) {
      local.subVectors(s.position, part.position).applyQuaternion(part.inverse);
      collider.closest(local, core);
      const reach = collider.radius + s.radius;
      const d = local.distanceTo(core);
      if (d >= reach || d < 1e-6) continue;

      normal.subVectors(local, core).divideScalar(d).applyQuaternion(part.quaternion);
      // contact point relative to the part's centre of mass, in world axes
      arm.copy(core).applyQuaternion(part.quaternion).addScaledVector(normal, collider.radius);

      const ws = 1 / s.mass, wp = 1 / part.mass;
      const overlap = reach - d;
      const share = ws / (ws + wp);
      s.position.addScaledVector(normal, overlap * share);
      part.offset.addScaledVector(normal, -overlap * (1 - share));
      part.position.addScaledVector(normal, -overlap * (1 - share));

      relative.crossVectors(part.omega, arm).add(part.velocity);
      relative.subVectors(s.velocity, relative);
      const approach = relative.dot(normal);
      if (approach >= 0) continue;

      const angular = armCross.crossVectors(arm, normal).lengthSq() / part.inertia;
      const rebound = Math.max(-SWARM.restitution * approach, SWARM.minRebound * SWARM.speed);
      const j = (rebound - approach) / (ws + wp + angular);
      s.velocity.addScaledVector(normal, j * ws);
      part.applyImpulse(impulse.copy(normal).multiplyScalar(-j), arm);
    }
  }

  sync(dt) {
    if (!this.active) return;
    this.clock += dt;
    for (const s of this.items) {
      const t = Math.min((this.clock - s.birth) / GROW_SECONDS, 1);
      const grown = 1 - (1 - t) ** 3; // ease-out
      s.mesh.scale.setScalar(s.size * grown);
      s.radius = s.size * 0.9 * grown;
      s.mesh.position.copy(s.position);
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      s.mesh.rotation.z += s.spin.z * dt;
    }
  }
}
