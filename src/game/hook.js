import * as THREE from 'three';

// The hook on its rope. While charging, a dotted arc and a ring show exactly where it will
// land and the pieces the reel-in path will snag get a marker, so throwing is never a
// guess. It flies, splashes, floats; reeling drags it along the surface and it collects
// every piece it passes. The rope sags between the hand and the hook.
const GRAB = 1.4, REEL = 3.6, MAX_ROPE = 30, G = 9.81, ROPE_PTS = 16, ARC_PTS = 60, MARKS = 6;
const HUD_YELLOW = new THREE.Color(0xffd666).multiplyScalar(5);   // unlit in an HDR scene
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _top = new THREE.Vector3();

export function throwVelocity(dir, power, out = new THREE.Vector3()) {
  out.copy(dir).multiplyScalar(7 + 11 * power);
  out.y += 2.5;
  return out;
}

// horizontal distance from p to the segment a-b
function segDist(p, a, b) {
  const abx = b.x - a.x, abz = b.z - a.z, l2 = abx * abx + abz * abz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / l2));
  return Math.hypot(p.x - (a.x + abx * t), p.z - (a.z + abz * t));
}

function hookMesh(patch) {
  const metal = new THREE.MeshStandardMaterial({ color: 0x8b9096, roughness: 0.4, metalness: 0.6 });
  patch(metal);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 6).translate(0, 0.17, 0), metal));
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * Math.PI) / 3, prong = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.16, 5).translate(0, 0.08, 0), metal);
    prong.position.y = 0.02;
    prong.rotation.set(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9);
    g.add(prong);
  }
  return g;
}

const unlit = (extra) => new THREE.MeshBasicMaterial({ color: HUD_YELLOW, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, ...extra });

export class Hook {
  constructor(world, fx, sound) {
    this.world = world;
    this.fx = fx;
    this.sound = sound;
    this.state = 'held';   // held | flying | water
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.carried = [];
    this.tick = 0;
    this.mesh = hookMesh(world.patchMaterial);
    this.mesh.visible = false;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ROPE_PTS * 3), 3));
    this.rope = new THREE.Line(rg, new THREE.LineBasicMaterial({ color: new THREE.Color(0x6b5a40).multiplyScalar(2) }));
    this.rope.frustumCulled = false;
    this.rope.visible = false;
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_PTS * 3).fill(-1e4), 3));
    this.arc = new THREE.Points(ag, new THREE.PointsMaterial({ color: HUD_YELLOW, size: 0.16, transparent: true, opacity: 0.95, depthWrite: false }));
    this.arc.frustumCulled = false;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.8, 36).rotateX(-Math.PI / 2), unlit());
    this.marks = Array.from({ length: MARKS }, () => new THREE.Mesh(new THREE.RingGeometry(0.34, 0.5, 24).rotateX(-Math.PI / 2), unlit()));
    world.scene.add(this.mesh, this.rope, this.arc, this.ring, ...this.marks);
    this.preview(null);
  }

  get out() { return this.state !== 'held'; }

  // aim aid while charging; hand === null hides it
  preview(hand, dir, power, water, debris, player) {
    this.arc.visible = this.ring.visible = hand !== null;
    for (const m of this.marks) m.visible = false;
    if (hand === null) return;
    const a = this.arc.geometry.attributes.position;
    _p.copy(hand);
    throwVelocity(dir, power, _v);
    let landed = false;
    for (let k = 0; k < ARC_PTS; k++) {
      if (landed) { a.setXYZ(k, 0, -1e4, 0); continue; }
      a.setXYZ(k, _p.x, _p.y, _p.z);
      for (let s = 0; s < 2; s++) {   // two physics steps per dot
        _v.y -= G * 0.02;
        _p.addScaledVector(_v, 0.02);
        if (Math.hypot(_p.x - player.x, _p.z - player.z) > MAX_ROPE) _v.x = _v.z = 0;
      }
      if (_p.y <= water) landed = true;
    }
    a.needsUpdate = true;
    this.ring.position.set(_p.x, water + 0.06, _p.z);
    let n = 0;
    for (const it of debris.items) {
      if (n >= MARKS) break;
      if (segDist(it.body.pos, _p, player) < GRAB) { const m = this.marks[n++]; m.visible = true; m.position.set(it.body.pos.x, it.body.pos.y + 0.4, it.body.pos.z); }
    }
  }

  throw(from, dir, power) {
    this.state = 'flying';
    this.pos.copy(from);
    throwVelocity(dir, power, this.vel);
    this.mesh.visible = this.rope.visible = true;
    this.sound.whoosh();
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
        const f = this.world.floaters;   // splash rings on the surface
        f.impacts.push({ x: this.pos.x, z: this.pos.z, t: f.time, amp: 0.05, size: 0.3 });
        if (f.impacts.length > 8) f.impacts.shift();
        this.fx.splash(this.pos, 0.5);
        this.sound.splash(0.4);
      }
    } else if (this.state === 'water') {
      this.pos.y = water + 0.03;
      if (reeling || dist > MAX_ROPE + 4) {
        if ((this.tick -= dt) <= 0) { this.tick = 0.11; this.sound.reel(); }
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
            this.fx.splash(this.pos, 0.25);
            this.sound.splash(0.2);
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
      // the rope: straight-ish in flight, hanging in a curve once the hook is in the water
      _top.set(this.pos.x, this.pos.y + 0.3, this.pos.z);
      const r = this.rope.geometry.attributes.position, len = hand.distanceTo(_top), sag = (this.state === 'water' ? 0.16 : 0.04) * len;
      for (let k = 0; k < ROPE_PTS; k++) {
        const t = k / (ROPE_PTS - 1);
        r.setXYZ(k, hand.x + (_top.x - hand.x) * t, hand.y + (_top.y - hand.y) * t - sag * 4 * t * (1 - t), hand.z + (_top.z - hand.z) * t);
      }
      r.needsUpdate = true;
    }
    return delivered;
  }
}
