import * as THREE from 'three';

// A rope that behaves like one: a chain of points between two ends that hangs under its own
// weight, goes slack, floats on the water and drapes over the deck (verlet integration,
// stretch-only links), drawn as a twisted-strand tube that is rebuilt every frame.
const _d = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3(), _ref = new THREE.Vector3();

export class Rope {
  constructor(material, { points = 24, radial = 5, radius = 0.011, lay = 0.035 } = {}) {
    this.n = points;
    this.radial = radial;
    this.radius = radius;
    this.lay = lay;
    this.p = Array.from({ length: points }, () => new THREE.Vector3());
    this.q = Array.from({ length: points }, () => new THREE.Vector3());   // where each point was a step ago
    const ring = radial + 1, verts = points * ring, idx = [];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(verts * 3).fill(1), 3));
    for (let i = 0; i < points - 1; i++) for (let j = 0; j < radial; j++) {
      const a = i * ring + j, b = a + ring;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  // straight from a to b, at rest
  reset(a, b) {
    for (let i = 0; i < this.n; i++) { this.p[i].lerpVectors(a, b, i / (this.n - 1)); this.q[i].copy(this.p[i]); }
  }

  // a, b: the ends; length: rope paid out between them; floor(point) -> lowest y the rope
  // can be there (the water it floats on, the deck it lies on)
  simulate(dt, a, b, length, floor) {
    const n = this.n, p = this.p, q = this.q;
    const steps = dt > 1 / 45 ? 2 : 1, h = Math.min(dt, 1 / 20) / steps, seg = length / (n - 1);
    for (let s = 0; s < steps; s++) {
      for (let i = 1; i < n - 1; i++) {
        _d.subVectors(p[i], q[i]).multiplyScalar(0.985);
        q[i].copy(p[i]);
        p[i].add(_d);
        p[i].y -= 9.81 * h * h;
      }
      for (let it = 0; it < 10; it++) {
        p[0].copy(a); p[n - 1].copy(b);
        for (let i = 0; i < n - 1; i++) {
          _d.subVectors(p[i + 1], p[i]);
          const l = _d.length() || 1e-6, k = (l - seg) / l;
          if (k <= 0) continue;   // a rope only resists being stretched
          if (i === 0) p[i + 1].addScaledVector(_d, -k);
          else if (i === n - 2) p[i].addScaledVector(_d, k);
          else { p[i].addScaledVector(_d, k * 0.5); p[i + 1].addScaledVector(_d, -k * 0.5); }
        }
      }
      for (let i = 1; i < n - 1; i++) {
        const y = floor(p[i]) + this.radius;
        if (p[i].y < y) {   // resting on something: it stops sinking and drags
          p[i].y = y;
          q[i].y = y;
          q[i].x += (p[i].x - q[i].x) * 0.25;
          q[i].z += (p[i].z - q[i].z) * 0.25;
        }
      }
    }
    p[0].copy(a); p[n - 1].copy(b);
  }

  // rebuild the tube around the points
  draw() {
    const { n, p, radial, radius } = this, ring = radial + 1, g = this.mesh.geometry;
    const pos = g.attributes.position.array, nor = g.attributes.normal.array, uv = g.attributes.uv.array;
    let arc = 0;
    _ref.set(0, 1, 0);
    for (let i = 0; i < n; i++) {
      _t.subVectors(p[Math.min(i + 1, n - 1)], p[Math.max(i - 1, 0)]);
      if (_t.lengthSq() < 1e-10) _t.set(0, -1, 0);
      _t.normalize();
      // carry the previous ring's normal along (no twisting where the rope bends)
      _n.copy(_ref).addScaledVector(_t, -_ref.dot(_t));
      if (_n.lengthSq() < 1e-6) _n.set(1, 0, 0).addScaledVector(_t, -_t.x);
      _n.normalize();
      _ref.copy(_n);
      _b.crossVectors(_t, _n);
      if (i > 0) arc += p[i].distanceTo(p[i - 1]);
      for (let j = 0; j < ring; j++) {
        const a = (j / radial) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = (i * ring + j) * 3;
        const nx = _n.x * c + _b.x * s, ny = _n.y * c + _b.y * s, nz = _n.z * c + _b.z * s;
        pos[k] = p[i].x + nx * radius; pos[k + 1] = p[i].y + ny * radius; pos[k + 2] = p[i].z + nz * radius;
        nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
        uv[(i * ring + j) * 2] = arc / this.lay; uv[(i * ring + j) * 2 + 1] = j / radial;
      }
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.uv.needsUpdate = true;
  }
}
