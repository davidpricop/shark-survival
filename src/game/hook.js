import * as THREE from 'three';
import { worldMaterials, grappleGeometry, softDot } from './materials.js';
import { Rope } from './rope.js';

// The hook on its rope. While charging, a dotted arc and a ring show exactly where it will
// land and the pieces the reel-in path will snag get a marker, so throwing is never a
// guess. It flies trailing its rope, splashes in, and reeling tows it along the surface:
// every piece it passes is caught and dragged behind it through the water (they stay
// floating bodies), and it climbs onto the deck when it reaches the raft.
const GRAB = 1.4, REEL = 3.6, MAX_ROPE = 30, G = 9.81, ARC_PTS = 48, MARKS = 6, EYE = 0.285, LEASH = 0.45;
const MARK = new THREE.Color(0xfff3d6);   // unlit aim marks; scaled by the sunlight so they read at any hour
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _eye = new THREE.Vector3();
const _q = new THREE.Quaternion(), _spin = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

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

const unlit = () => new THREE.MeshBasicMaterial({ color: MARK.clone(), transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });

export class Hook {
  // deckAt(point) -> height of the raft's deck under a point, or a very low number off the raft
  constructor(world, fx, sound, deckAt) {
    this.world = world;
    this.fx = fx;
    this.sound = sound;
    this.deckAt = deckAt;
    this.state = 'held';   // held | flying | water
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.carried = [];
    this.tick = 0;
    this.wake = 0;
    this.spin = 0;
    this.ropeLen = 0;
    const mats = worldMaterials(world.patchMaterial);
    this.mesh = new THREE.Mesh(grappleGeometry(), mats.metal);
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.rope = new Rope(mats.rope);
    this.rope.mesh.visible = false;
    world.floaters.scene.add(this.mesh, this.rope.mesh);   // with the floaters: they cast sharp shadows

    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_PTS * 3).fill(-1e4), 3));
    this.arc = new THREE.Points(ag, new THREE.PointsMaterial({ color: MARK.clone(), map: softDot(), size: 0.11, transparent: true, opacity: 0.9, depthWrite: false }));
    this.arc.frustumCulled = false;
    const ringGeo = new THREE.RingGeometry(0.62, 0.7, 48).rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, unlit());
    this.ring.add(new THREE.Mesh(new THREE.CircleGeometry(0.07, 16).rotateX(-Math.PI / 2), this.ring.material));
    const markGeo = new THREE.RingGeometry(0.4, 0.45, 32).rotateX(-Math.PI / 2);
    this.marks = Array.from({ length: MARKS }, () => new THREE.Mesh(markGeo, this.ring.material));
    for (const o of [this.arc, this.ring, ...this.marks]) o.renderOrder = 6;
    world.waterScene.add(this.arc, this.ring, ...this.marks);   // after the water surface, or the sea behind would hide them
    this.preview(null);
  }

  get out() { return this.state !== 'held'; }

  // aim aid while charging; hand === null hides it
  preview(hand, dir, power, water, debris, player) {
    this.arc.visible = this.ring.visible = hand !== null;
    for (const m of this.marks) m.visible = false;
    if (hand === null) return;
    const level = this.world.sky.sunColor.y * 0.75 + 0.4;
    this.arc.material.color.copy(MARK).multiplyScalar(level);
    this.ring.material.color.copy(MARK).multiplyScalar(level);
    const a = this.arc.geometry.attributes.position;
    _p.copy(hand);
    throwVelocity(dir, power, _v);
    let landed = false;
    for (let k = 0; k < ARC_PTS; k++) {
      if (landed || k < 2) { a.setXYZ(k, 0, -1e4, 0); if (landed) continue; } else a.setXYZ(k, _p.x, _p.y, _p.z);
      for (let s = 0; s < 3; s++) {   // three physics steps per dot
        _v.y -= G * 0.016;
        _p.addScaledVector(_v, 0.016);
        if (Math.hypot(_p.x - player.x, _p.z - player.z) > MAX_ROPE) _v.x = _v.z = 0;
      }
      if (_p.y <= water) landed = true;
    }
    a.needsUpdate = true;
    this.ring.position.set(_p.x, water + 0.07, _p.z);
    let n = 0;
    for (const it of debris.items) {
      if (n >= MARKS) break;
      if (segDist(it.body.pos, _p, player) < GRAB) { const m = this.marks[n++]; m.visible = true; m.position.set(it.body.pos.x, it.body.pos.y + 0.3, it.body.pos.z); }
    }
  }

  throw(from, dir, power) {
    this.state = 'flying';
    this.pos.copy(from);
    throwVelocity(dir, power, this.vel);
    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.setFromUnitVectors(UP, _d.copy(this.vel).normalize().negate());
    this.rope.reset(from, this.pos);
    this.ropeLen = 0.2;
    this.mesh.visible = this.rope.mesh.visible = true;
    this.sound.whoosh();
  }

  // water: sea level at the hook, waterNear: at the player. Returns the debris items
  // delivered to the player this frame (an array, maybe empty), or null.
  update(dt, { water, waterNear, reeling, hand, player, debris }) {
    let delivered = null;
    _d.subVectors(player, this.pos).setY(0);
    const dist = _d.length();
    if (this.state === 'flying') {
      this.vel.y -= G * dt;
      if (dist > MAX_ROPE) this.vel.x = this.vel.z = 0;   // the rope runs out
      this.pos.addScaledVector(this.vel, dt);
      this.spin += dt * 7;
      // the eye trails behind: the rope is pulling on it
      _q.setFromUnitVectors(UP, _v.copy(this.vel).normalize().negate()).multiply(_spin.setFromAxisAngle(UP, this.spin));
      this.mesh.quaternion.slerp(_q, Math.min(1, dt * 14));
      const deck = this.deckAt(this.pos);
      if (this.pos.y <= Math.max(water, deck + 0.05)) {
        this.state = 'water';
        if (deck > water) this.sound.reel();   // a clatter on the boards
        else {
          this.pos.y = water;
          const f = this.world.floaters;   // splash rings on the surface
          f.impacts.push({ x: this.pos.x, z: this.pos.z, t: f.time, amp: 0.05, size: 0.3 });
          if (f.impacts.length > 8) f.impacts.shift();
          this.fx.splash(this.pos, 0.45);
          this.sound.splash(0.4);
        }
      }
    } else if (this.state === 'water') {
      const moving = reeling || dist > MAX_ROPE + 4;
      if (moving) {
        if ((this.tick -= dt) <= 0) { this.tick = 0.11; this.sound.reel(); }
        if (dist < 1.6) {
          delivered = this.carried;
          this.carried = [];
          this.state = 'held';
          this.mesh.visible = this.rope.mesh.visible = false;
        } else {
          this.pos.addScaledVector(_d.normalize(), Math.min(REEL * dt, dist));
          const hit = debris.nearest(this.pos, GRAB);
          if (hit) {
            debris.hookOn(hit);
            this.carried.push(hit);
            this.fx.splash(hit.body.pos, 0.3);
            this.sound.splash(0.2);
          }
          if ((this.wake -= dt) <= 0) { this.wake = 0.22; if (this.deckAt(this.pos) < water) this.fx.splash(this.pos, 0.08); }
        }
      }
      // just under the surface while it is towed, or lying on the deck once it gets there
      const deck = this.deckAt(this.pos), rest = Math.max(water - 0.07, deck + 0.04);
      this.pos.y += (rest - this.pos.y) * Math.min(1, dt * 10);
      // eye towards whoever is pulling, prongs trailing
      _v.subVectors(player, this.pos).setY(0).normalize();
      _v.y = deck > water ? 0.12 : 0.4;
      _q.setFromUnitVectors(UP, _v.normalize());
      this.mesh.quaternion.slerp(_q, Math.min(1, dt * 8));
    }

    // what it caught is towed through the water on a short leash (the floaters' own drag
    // and buoyancy do the rest: it bobs, turns and bumps into the raft)
    for (const it of this.carried) {
      const b = it.body;
      _v.subVectors(this.pos, b.pos).setY(0);
      const l = _v.length();
      if (l > LEASH) b.vel.addScaledVector(_v, (Math.min((l - LEASH) * 18, 45) * dt) / l);
    }

    if (this.state !== 'held') {
      this.mesh.position.copy(this.pos);
      _eye.set(0, EYE, 0).applyQuaternion(this.mesh.quaternion).add(this.pos);
      const span = hand.distanceTo(_eye);
      const want = this.state === 'flying' ? span * 1.02 + 0.05 : reeling ? span * 1.01 + 0.05 : Math.max(span * 1.07, span + 0.35);
      this.ropeLen = Math.max(span, this.ropeLen + (want - this.ropeLen) * Math.min(1, dt * 5));
      const hx = hand.x, hz = hand.z, total = Math.hypot(_eye.x - hx, _eye.z - hz) || 1;
      this.rope.simulate(dt, hand, _eye, this.ropeLen, (pt) => {
        const t = Math.min(1, Math.hypot(pt.x - hx, pt.z - hz) / total);
        return Math.max(waterNear + (water - waterNear) * t - 0.02, this.deckAt(pt));
      });
      this.rope.draw();
    }
    return delivered;
  }
}
