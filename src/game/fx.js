import * as THREE from 'three';

// Short particle bursts: splashes where things hit the water, wood chips where the shark
// bites. Unlit points in an HDR scene, so their colours are scaled up to read like
// sunlit foam after the tone mapping.
const MAX = 480;

export class Fx {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 3).fill(-1e4);
    this.vel = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.11, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.next = 0;
    this.alive = 0;
  }

  emit(p, count, { speed, up, color, bright, life }) {
    const c = new THREE.Color(color).multiplyScalar(bright);
    for (let k = 0; k < count; k++) {
      const i = this.next++ % MAX, j = i * 3, a = Math.random() * Math.PI * 2, r = Math.random();
      this.pos[j] = p.x + Math.cos(a) * r * 0.25;
      this.pos[j + 1] = p.y + 0.05;
      this.pos[j + 2] = p.z + Math.sin(a) * r * 0.25;
      this.vel[j] = Math.cos(a) * speed * (0.3 + r);
      this.vel[j + 1] = up * (0.55 + 0.6 * Math.random());
      this.vel[j + 2] = Math.sin(a) * speed * (0.3 + r);
      this.col[j] = c.r; this.col[j + 1] = c.g; this.col[j + 2] = c.b;
      this.life[i] = life * (0.6 + 0.6 * Math.random());
    }
    this.alive = Math.min(MAX, this.alive + count);
  }

  splash(p, size = 1) { this.emit(p, Math.round(10 + 16 * size), { speed: 1.2 + size, up: 2 + 1.6 * size, color: 0xeaf6ff, bright: 7, life: 0.85 }); }
  chips(p) { this.emit(p, 12, { speed: 1.6, up: 2.4, color: 0x9c6b3c, bright: 3, life: 1 }); }

  update(dt) {
    if (this.alive === 0) return;
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[j + 1] = -1e4; continue; }
      alive++;
      this.vel[j + 1] -= 9.81 * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
    }
    this.alive = alive;
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
