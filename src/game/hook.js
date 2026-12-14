import * as THREE from 'three';

// The hook on its rope: charge and throw it, it flies, lands and floats; reel it in along
// the surface and it snags any debris it passes. Reaching the player hands over the catch.
const GRAB = 1.4, REEL = 3.4, MAX_ROPE = 30, G = 9.81;
const _d = new THREE.Vector3();

function hookMesh(patch) {
  const metal = new THREE.MeshStandardMaterial({ color: 0x8b9096, roughness: 0.4, metalness: 0.8 });
  patch(metal);
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 6).translate(0, 0.17, 0), metal);
  g.add(shaft);
  for (let k = 0; k < 3; k++) {   // three prongs splayed up and out
    const a = (k * 2 * Math.PI) / 3;
    const prong = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.16, 5).translate(0, 0.08, 0), metal);
    prong.position.set(0, 0.02, 0);
    prong.rotation.set(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9);
    g.add(prong);
  }
  return g;
}

export class Hook {
  constructor(world) {
    this.world = world;
    this.state = 'held';   // held | flying | water
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.carried = [];
    this.mesh = hookMesh(world.patchMaterial);
    this.mesh.visible = false;
    world.scene.add(this.mesh);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.rope = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x3b3024 }));
    this.rope.frustumCulled = false;
    this.rope.visible = false;
    world.scene.add(this.rope);
  }

  get out() { return this.state !== 'held'; }

  throw(from, dir, power) {
    this.state = 'flying';
    this.pos.copy(from);
    this.vel.copy(dir).multiplyScalar(7 + 11 * power);
    this.vel.y += 2.5;
    this.mesh.visible = this.rope.visible = true;
  }

  // returns the debris items delivered to the player this frame (or null)
  update(dt, { water, reeling, hand, player, debris }) {
    let delivered = null;
    _d.subVectors(player, this.pos).setY(0);
    const dist = _d.length();
    if (this.state === 'flying') {
      this.vel.y -= G * dt;
      if (dist > MAX_ROPE) this.vel.x = this.vel.z = 0;   // the rope runs out
      this.pos.addScaledVector(this.vel, dt);
      if (this.pos.y <= water) {
        this.state = 'water';
        this.pos.y = water;
        const f = this.world.floaters;   // splash rings
        f.impacts.push({ x: this.pos.x, z: this.pos.z, t: f.time, amp: 0.05, size: 0.3 });
        if (f.impacts.length > 8) f.impacts.shift();
      }
    } else if (this.state === 'water') {
      this.pos.y = water + 0.03;
      if (reeling || dist > MAX_ROPE + 4) {
        if (dist < 1.6) {
          delivered = this.carried;
          this.carried = [];
          this.state = 'held';
          this.mesh.visible = this.rope.visible = false;
        } else {
          this.pos.addScaledVector(_d.normalize(), Math.min(REEL * dt, dist));
          const hit = debris.nearest(this.pos, GRAB);
          if (hit) {
            debris.take(hit);
            this.world.scene.add(hit.body.object);
            this.carried.push(hit);
          }
        }
      }
    }
    this.carried.forEach((it, k) => {   // the catch trails behind the hook
      const o = it.body.object;
      o.position.set(this.pos.x + Math.sin(k * 2.1) * 0.5, water + 0.05, this.pos.z + Math.cos(k * 2.1) * 0.5);
      o.updateMatrixWorld();
    });
    if (this.state !== 'held') {
      this.mesh.position.copy(this.pos);
      const p = this.rope.geometry.attributes.position;
      p.setXYZ(0, hand.x, hand.y, hand.z);
      p.setXYZ(1, this.pos.x, this.pos.y + 0.3, this.pos.z);
      p.needsUpdate = true;
    }
    return delivered;
  }
}
