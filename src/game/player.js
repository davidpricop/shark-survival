import * as THREE from 'three';
import { THICK, TILE } from './raft.js';

// First-person player. On the raft the position lives in raft coordinates, so the deck
// carries you as it pitches and drifts; the view follows part of the raft's roll. Off the
// edge you swim at the surface (eyes just above it), hold dive to go under, and climb
// back on from close to an edge.
const EYE = 1.6, WALK = 2.6, SWIM = 1.6, DIVE = 1.5, JUMP = 3.8, G = 9.81;
const LOOK = 0.0055;   // rad per touch pixel
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _d = new THREE.Vector3(), _l = new THREE.Vector3();
const _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

export class Player {
  constructor(raft, camera) {
    this.raft = raft;
    this.camera = camera;
    this.mode = 'raft';
    this.local = new THREE.Vector3();   // feet on the deck (raft frame, x and z)
    this.pos = new THREE.Vector3();     // eyes (world)
    this.yaw = Math.PI * 0.8;
    this.pitch = -0.15;
    this.air = 0;                       // jump height above the deck
    this.vy = 0;
    this.lastRaftYaw = raft.yaw();
    this.water = 0;                     // surface height here (1-3 frames old)
    this.canClimb = false;
    this.headUnder = false;
    this.landed = false;
    this.sens = 1;            // look sensitivity multiplier (settings)
    this.onFall = null;
    raft.onShift = (s) => this.local.sub(s);
    this.placeCamera();
  }

  get inWater() { return this.mode === 'water'; }

  update(dt, inp, waterH) {
    this.water = waterH;
    this.landed = false;
    this.yaw -= inp.look.x * LOOK * this.sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - inp.look.y * LOOK * this.sens, -1.45, 1.45);
    _f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _d.copy(_f).multiplyScalar(inp.move.y).addScaledVector(_r, inp.move.x);
    if (this.mode === 'raft') this.onRaft(dt, inp); else this.swim(dt, inp);
    this.placeCamera(dt);
  }

  onRaft(dt, inp) {
    const raft = this.raft;   // (the raft holds its heading, so the view never turns by itself)
    _l.copy(_d).applyQuaternion(_q.copy(raft.body.quat).invert());
    _l.y = 0;
    this.local.addScaledVector(_l, WALK * dt);
    if (inp.taps.has('jump') && this.air === 0) this.vy = JUMP;
    if (this.vy !== 0 || this.air > 0) {
      this.vy -= G * dt;
      this.air = Math.max(0, this.air + this.vy * dt);
      if (this.air === 0) { this.vy = 0; this.landed = true; }
    }
    if (!raft.tileAt(this.local.x, this.local.z) && this.air < 0.4) this.fall();
  }

  fall() {
    this.raft.toWorld(_w.set(this.local.x, THICK / 2 + EYE * 0.5 + this.air, this.local.z), this.pos);
    this.mode = 'water';
    this.vy = 0;
    this.air = 0;
    this.onFall?.();
  }

  swim(dt, inp) {
    this.pos.addScaledVector(_d, SWIM * dt);
    const top = this.water + 0.1;   // floating: eyes just above the surface
    if (inp.held.has('dive')) this.vy = -DIVE;
    else this.vy = Math.min(this.vy + 4 * dt, 1.4);
    this.pos.y = Math.max(Math.min(this.pos.y + this.vy * dt, top), -14);
    if (this.pos.y >= top) this.vy = 0;
    this.headUnder = this.pos.y < this.water - 0.05;

    // the nearest deck edge within reach
    this.raft.toLocal(this.pos, _l);
    let best = null, bestD = Infinity;
    for (const t of this.raft.tiles.values()) {
      const c = this.raft.cellCenter(t.i, t.j);
      const dx = Math.max(Math.abs(_l.x - c.x) - TILE / 2, 0), dz = Math.max(Math.abs(_l.z - c.z) - TILE / 2, 0);
      const d = Math.hypot(dx, dz);
      if (d < bestD) { bestD = d; best = c; }
    }
    this.canClimb = bestD < 1.2 && this.pos.y > this.water - 1.5;
    if (this.canClimb && inp.taps.has('climb')) {
      const m = TILE / 2 - 0.3;
      this.local.set(THREE.MathUtils.clamp(_l.x, best.x - m, best.x + m), 0, THREE.MathUtils.clamp(_l.z, best.z - m, best.z + m));
      this.mode = 'raft';
      this.air = this.vy = 0;
      this.canClimb = this.headUnder = false;
      this.lastRaftYaw = this.raft.yaw();
    }
  }

  // Against motion sickness the horizon always stays level (no roll from the raft or the
  // waves) and the rise and fall under the deck is smoothed a little.
  placeCamera(dt = 0) {
    const cam = this.camera;
    cam.quaternion.setFromEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'));
    if (this.mode === 'raft') this.raft.toWorld(_w.set(this.local.x, THICK / 2 + EYE + this.air, this.local.z), this.pos);
    this.viewY = dt > 0 ? this.viewY + (this.pos.y - this.viewY) * Math.min(1, dt * 6) : this.pos.y;
    cam.position.set(this.pos.x, this.viewY, this.pos.z);
  }

  // unit vector the player is looking along (world)
  forward(out = new THREE.Vector3()) { return out.set(0, 0, -1).applyQuaternion(this.camera.quaternion); }
}
