import * as THREE from 'three';
import { softDot } from './materials.js';

// Short particle bursts: splashes where things hit the water (heavy drops that fly and
// fall, plus a puff of fine spray that hangs and fades), wood chips where the shark bites.
// Soft round sprites lit by the sun's own colour, so they sit in the scene at any hour.
const MAX = 640;

const VERT = /* glsl */`
attribute vec3 tint;
attribute vec2 look;   // size (m), alpha
uniform float uScale;
varying vec4 vCol;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = look.x * uScale / max(-mv.z, 0.05);
  vCol = vec4(tint, look.y);
}`;
const FRAG = /* glsl */`
uniform sampler2D uMap;
uniform vec3 uLight;
varying vec4 vCol;
void main() {
  float a = texture2D(uMap, gl_PointCoord).a * vCol.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vCol.rgb * uLight, a);
}`;

export class Fx {
  constructor(world) {
    this.world = world;
    this.pos = new Float32Array(MAX * 3).fill(-1e4);
    this.vel = new Float32Array(MAX * 3);
    this.tint = new Float32Array(MAX * 3);
    this.look = new Float32Array(MAX * 2);
    // per particle: life left, whole life, gravity, growth (m/s), starting alpha, drag
    this.life = new Float32Array(MAX);
    this.span = new Float32Array(MAX);
    this.grav = new Float32Array(MAX);
    this.grow = new Float32Array(MAX);
    this.alpha = new Float32Array(MAX);
    this.drag = new Float32Array(MAX);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3));
    geo.setAttribute('look', new THREE.BufferAttribute(this.look, 2));
    this.uniforms = { uMap: { value: softDot() }, uScale: { value: 300 }, uLight: { value: new THREE.Vector3(1, 1, 1) } };
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    // drawn with the water, after its surface: in the main scene the sea behind a particle
    // would be painted over it (nothing transparent writes depth)
    world.waterScene.add(this.points);
    this.next = 0;
    this.alive = 0;
  }

  one(x, y, z, vx, vy, vz, { color, size, alpha, life, grav = 9.81, grow = 0, drag = 0 }) {
    const i = this.next++ % MAX, j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.tint[j] = color[0]; this.tint[j + 1] = color[1]; this.tint[j + 2] = color[2];
    this.look[i * 2] = size; this.look[i * 2 + 1] = alpha;
    this.life[i] = this.span[i] = life;
    this.grav[i] = grav; this.grow[i] = grow; this.alpha[i] = alpha; this.drag[i] = drag;
    this.alive++;
  }

  // water thrown up at p; size ~0.2 (a pebble) to 1.5 (a body)
  splash(p, size = 1) {
    const drops = Math.round(8 + 18 * size), puffs = Math.round(2 + 4 * size), white = [0.92, 0.95, 0.97];
    for (let k = 0; k < drops; k++) {
      const a = Math.random() * Math.PI * 2, r = Math.random(), s = (0.5 + 1.3 * size) * (0.3 + r);
      this.one(p.x + Math.cos(a) * r * 0.2 * size, p.y + 0.03, p.z + Math.sin(a) * r * 0.2 * size,
        Math.cos(a) * s, (1.6 + 2 * size) * (0.5 + 0.7 * Math.random()), Math.sin(a) * s,
        { color: white, size: 0.022 + 0.04 * Math.random(), alpha: 0.85, life: 0.5 + 0.5 * Math.random() });
    }
    for (let k = 0; k < puffs; k++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.3 * size;
      this.one(p.x + Math.cos(a) * r, p.y + 0.08, p.z + Math.sin(a) * r,
        Math.cos(a) * 0.5 * size, 0.7 + 0.9 * size * Math.random(), Math.sin(a) * 0.5 * size,
        { color: white, size: 0.12 + 0.16 * size, alpha: 0.05, life: 0.5 + 0.4 * Math.random(), grav: 1.5, grow: 0.45 * size, drag: 2 });   // fine spray: barely there
    }
  }

  // splinters from a bitten board
  chips(p) {
    for (let k = 0; k < 14; k++) {
      const a = Math.random() * Math.PI * 2, s = 0.6 + 1.6 * Math.random(), d = 0.35 + 0.3 * Math.random();
      this.one(p.x, p.y + 0.05, p.z, Math.cos(a) * s, 1.6 + 2 * Math.random(), Math.sin(a) * s,
        { color: [0.34 * d, 0.24 * d, 0.15 * d], size: 0.035 + 0.045 * Math.random(), alpha: 1, life: 0.7 + 0.5 * Math.random() });
    }
  }

  update(dt) {
    const w = this.world, sun = w.sky.sunColor;
    this.uniforms.uScale.value = w.hdrRT.height / (2 * Math.tan(THREE.MathUtils.degToRad(w.camera.fov) / 2));
    this.uniforms.uLight.value.set(sun.x * 0.75 + 0.5, sun.y * 0.75 + 0.6, sun.z * 0.75 + 0.75);   // sun + a little sky
    if (this.alive === 0) return;
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      const j = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[j + 1] = -1e4; continue; }
      alive++;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[j] *= k; this.vel[j + 2] *= k;
      this.vel[j + 1] = this.vel[j + 1] * k - this.grav[i] * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      this.look[i * 2] += this.grow[i] * dt;
      this.look[i * 2 + 1] = this.alpha[i] * Math.min(1, (this.life[i] / this.span[i]) * 2.5);   // fade over the last 40 %
    }
    this.alive = alive;
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.tint.needsUpdate = a.look.needsUpdate = true;
  }
}
