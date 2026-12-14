import * as THREE from 'three';
import { makeFloater } from '../ocean/scene/floaterMeshes.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';

// Flotsam drifting past the raft: planks, crates and barrels as Ultra-Water floaters. The
// raft rides a current and the debris doesn't, so it streams past; new pieces appear
// ahead along the drift and the ones left far behind are dropped.
const COUNT = 12, AHEAD = [42, 62], SIDE = 20, DROP = 80;
const KINDS = [['plank', 0.5], ['crate', 0.25], ['barrel', 0.25]];
const _rel = new THREE.Vector3(), _dir = new THREE.Vector3();

function plankDesc(patch) {
  const material = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x9c7449).multiplyScalar(0.85 + 0.3 * Math.random()), roughness: 0.85 });
  patch(material);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.07, 0.24), material);
  mesh.receiveShadow = true;
  mesh.layers.enable(REFLECT_LAYER);
  const samples = [-0.525, -0.175, 0.175, 0.525].map((x) => new THREE.Vector3(x, 0, 0));
  return { kind: 'plank', object: mesh, size: new THREE.Vector3(1.4, 0.07, 0.24), volume: 1.4 * 0.07 * 0.24, density: 450, samples, cellHeight: 0.07 };
}

function lootFor(kind) {
  if (kind === 'plank') return { wood: 1 };
  if (kind === 'crate') return Math.random() < 0.45 ? { wood: 2, food: 1 } : { wood: 2 };
  return Math.random() < 0.5 ? { plastic: 2, water: 1 } : { plastic: 2 };
}

function pickKind() {
  let r = Math.random();
  for (const [k, w] of KINDS) { if ((r -= w) <= 0) return k; }
  return KINDS[0][0];
}

export class Debris {
  constructor(world, raft) {
    this.world = world;
    this.raft = raft;
    this.items = [];
    this.dir = raft.current.clone().setY(0).normalize();
    for (let i = 0; i < COUNT; i++) this.spawn(true);
  }

  spawn(initial) {
    const side = new THREE.Vector3(-this.dir.z, 0, this.dir.x);
    let ahead = THREE.MathUtils.lerp(initial ? -25 : AHEAD[0], AHEAD[1], Math.random());
    let across = (Math.random() * 2 - 1) * SIDE;
    if (Math.abs(ahead) < 7 && Math.abs(across) < 7) across += Math.sign(across || 1) * 8;   // not on the raft
    const pos = this.raft.body.pos.clone().addScaledVector(this.dir, ahead).addScaledVector(side, across).setY(0.25);
    const kind = pickKind();
    const desc = kind === 'plank' ? plankDesc(this.world.patchMaterial) : makeFloater(kind, this.world.patchMaterial);
    const body = this.world.floaters.addBody(desc, pos);
    this.items.push({ kind, body, loot: lootFor(kind) });
  }

  update() {
    const floaters = this.world.floaters;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (!floaters.bodies.includes(it.body)) { this.items.splice(i, 1); continue; }   // evicted
      _rel.subVectors(it.body.pos, this.raft.body.pos).setY(0);
      if (_rel.length() > DROP && _rel.dot(this.dir) < 0) {
        floaters.remove(it.body);
        it.body.object.geometry.dispose();
        it.body.object.material.dispose();
        this.items.splice(i, 1);
      }
    }
    while (this.items.length < COUNT) this.spawn(false);
  }

  // nearest piece within reach of a point (horizontal distance), optionally in front of dir
  nearest(p, reach, dir = null, minDot = 0.6) {
    let best = null, bestD = reach;
    for (const it of this.items) {
      _rel.subVectors(it.body.pos, p).setY(0);
      const d = _rel.length();
      if (d >= bestD) continue;
      if (dir && d > 0.5 && _rel.normalize().dot(_dir.copy(dir).setY(0).normalize()) < minDot) continue;
      best = it; bestD = d;
    }
    return best;
  }

  // out of the water: no longer a floater, the caller carries or discards the mesh
  take(item) {
    this.items.splice(this.items.indexOf(item), 1);
    this.world.floaters.remove(item.body);
    return item;
  }
}
