// Simple analytic colliders, defined in the same coordinates as the part's mesh.
// Each one returns the closest point of its "core" (point, segment, circle or shell);
// a sphere touches it when its distance to that point is below radius + sphere radius.
// probes() samples the same shape with spheres, for part-to-part collisions.
import * as THREE from 'three';

const v = (a) => new THREE.Vector3(...a);

// two unit vectors perpendicular to n
function basis(n) {
  const u = new THREE.Vector3(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize();
  return [u, new THREE.Vector3().crossVectors(n, u)];
}

export function sphere(center, radius) {
  const c = v(center);
  return {
    radius,
    shift(o) { c.sub(o); },
    closest(p, out) { return out.copy(c); },
    probes() { return [{ center: c.clone(), radius }]; },
  };
}

export function capsule(from, to, radius) {
  const a = v(from), b = v(to);
  const ab = new THREE.Vector3(), ap = new THREE.Vector3();
  return {
    radius,
    shift(o) { a.sub(o); b.sub(o); },
    closest(p, out) {
      ab.subVectors(b, a);
      const t = THREE.MathUtils.clamp(ap.subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
      return out.copy(a).addScaledVector(ab, t);
    },
    probes() {
      const steps = Math.max(1, Math.ceil(a.distanceTo(b) / radius));
      return Array.from({ length: steps + 1 }, (_, i) => ({ center: a.clone().lerp(b, i / steps), radius }));
    },
  };
}

// Ring in the plane perpendicular to `normal`. Objects can fly through the hole.
export function torus(center, normal, ringRadius, tubeRadius) {
  const c = v(center), n = v(normal).normalize();
  const d = new THREE.Vector3();
  return {
    radius: tubeRadius,
    shift(o) { c.sub(o); },
    closest(p, out) {
      d.subVectors(p, c).addScaledVector(n, -d.dot(n));
      if (d.lengthSq() < 1e-8) d.set(1, 0, 0).addScaledVector(n, -n.x);
      return out.copy(c).addScaledVector(d.normalize(), ringRadius);
    },
    probes() {
      const [u, w] = basis(n);
      return Array.from({ length: 16 }, (_, i) => {
        const t = (i / 16) * Math.PI * 2;
        const center = c.clone().addScaledVector(u, Math.cos(t) * ringRadius).addScaledVector(w, Math.sin(t) * ringRadius);
        return { center, radius: tubeRadius };
      });
    },
  };
}

// Spherical shell cap (e.g. a hat): all directions within `angle` radians of `axis`.
export function dome(center, axis, shellRadius, angle, thickness) {
  const c = v(center), a = v(axis).normalize();
  const d = new THREE.Vector3(), side = new THREE.Vector3();
  return {
    radius: thickness / 2,
    shift(o) { c.sub(o); },
    closest(p, out) {
      d.subVectors(p, c).normalize();
      const along = d.dot(a);
      if (along < Math.cos(angle)) {
        side.copy(d).addScaledVector(a, -along);
        if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
        d.copy(a).multiplyScalar(Math.cos(angle)).addScaledVector(side.normalize(), Math.sin(angle));
      }
      return out.copy(c).addScaledVector(d, shellRadius);
    },
    probes() {
      const [u, w] = basis(a);
      const list = [];
      for (let ring = 0; ring <= 4; ring++) { // pole, then four circles out to the rim
        const polar = (angle * ring) / 4;
        const count = ring === 0 ? 1 : ring * 6;
        for (let i = 0; i < count; i++) {
          const t = (i / count) * Math.PI * 2;
          const center = c.clone()
            .addScaledVector(a, Math.cos(polar) * shellRadius)
            .addScaledVector(u, Math.sin(polar) * Math.cos(t) * shellRadius)
            .addScaledVector(w, Math.sin(polar) * Math.sin(t) * shellRadius);
          list.push({ center, radius: thickness / 2 });
        }
      }
      return list;
    },
  };
}
