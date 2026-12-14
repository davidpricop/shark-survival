import * as THREE from 'three';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';
import { assets } from './assets.js';
import { worldMaterials, boardGeometry } from './materials.js';

// Flotsam drifting past the raft as Ultra-Water floaters: loose boards and photoscanned
// props (Poly Haven, CC0) at their real size. The raft rides a current and the debris
// doesn't, so it streams past; new pieces appear ahead along the drift and the ones left
// far behind are dropped. Meshes and materials are shared between pieces.
const COUNT = 12, AHEAD = [42, 62], SIDE = 20, DROP = 80;
const chance = (p, a, b) => () => (Math.random() < p ? a : b);
// density: kg/m3 of the whole piece (air inside the plastic ones); fill: share of the
// bounding box that is solid; lie: turned on its side, the way a barrel floats
const KINDS = [
  { kind: 'plank', w: 0.36, loot: () => ({ wood: 1 }) },
  { kind: 'wooden_crate_02', w: 0.14, density: 380, fill: 0.85, loot: chance(0.45, { wood: 2, food: 1 }, { wood: 2 }) },
  { kind: 'plastic_crate_03', w: 0.12, density: 170, fill: 0.5, loot: () => ({ plastic: 2 }) },
  { kind: 'Barrel_02', w: 0.11, density: 160, fill: 0.78, lie: true, loot: chance(0.5, { plastic: 2, water: 1 }, { plastic: 2 }) },
  { kind: 'plastic_jerrycan', w: 0.11, density: 200, fill: 0.8, loot: chance(0.6, { plastic: 1, water: 1 }, { plastic: 1 }) },
  { kind: 'plastic_bottle_gallon', w: 0.09, density: 150, fill: 0.7, loot: chance(0.4, { plastic: 1, water: 1 }, { plastic: 1 }) },
  { kind: 'lifebuoy', w: 0.07, density: 120, fill: 0.4, loot: () => ({ plastic: 2 }) },
];
const _rel = new THREE.Vector3(), _dir = new THREE.Vector3();

function pickKind() {
  let r = Math.random();
  for (const k of KINDS) { if ((r -= k.w) <= 0) return k; }
  return KINDS[0];
}

// 2 x 2 x 2 buoyancy cells over a box
function octants(size) {
  const q = size.clone().multiplyScalar(0.25), out = [];
  for (const x of [-q.x, q.x]) for (const y of [-q.y, q.y]) for (const z of [-q.z, q.z]) out.push(new THREE.Vector3(x, y, z));
  return out;
}

export class Debris {
  constructor(world, raft) {
    this.world = world;
    this.raft = raft;
    this.items = [];
    this.dir = raft.current.clone().setY(0).normalize();
    this.mats = worldMaterials(world.patchMaterial);
    this.boards = Array.from({ length: 8 }, (_, b) => boardGeometry(1.4, 0.2, 0.05, b, b % 2 === 1));
    // each prop once: centred on its middle (the floaters' origin), size from its real bounds
    this.props = {};
    for (const k of KINDS) {
      if (k.kind === 'plank') continue;
      const src = assets.models[k.kind];
      src.rotation.set(0, 0, k.lie ? Math.PI / 2 : 0);
      src.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(src);
      this.props[k.kind] = { size: box.getSize(new THREE.Vector3()), center: box.getCenter(new THREE.Vector3()) };
    }
    for (let i = 0; i < COUNT; i++) this.spawn(true);
  }

  describe(k) {
    if (k.kind === 'plank') {
      const mesh = new THREE.Mesh(this.boards[Math.floor(Math.random() * 8)], this.mats.planks);
      mesh.receiveShadow = true;
      mesh.layers.enable(REFLECT_LAYER);
      const samples = [-0.525, -0.175, 0.175, 0.525].map((x) => new THREE.Vector3(x, 0, 0));
      return { kind: 'plank', object: mesh, size: new THREE.Vector3(1.4, 0.05, 0.2), volume: 1.4 * 0.05 * 0.2, density: 450, samples, cellHeight: 0.05 };
    }
    const { size, center } = this.props[k.kind];
    const inner = assets.models[k.kind].clone(true);
    inner.position.copy(center).negate();
    const object = new THREE.Group();
    object.add(inner);
    return { kind: k.kind, object, size, volume: size.x * size.y * size.z * k.fill, density: k.density, samples: octants(size), cellHeight: size.y / 2 };
  }

  spawn(initial) {
    const side = new THREE.Vector3(-this.dir.z, 0, this.dir.x);
    let ahead = THREE.MathUtils.lerp(initial ? -25 : AHEAD[0], AHEAD[1], Math.random());
    let across = (Math.random() * 2 - 1) * SIDE;
    if (Math.abs(ahead) < 7 && Math.abs(across) < 7) across += Math.sign(across || 1) * 8;   // not on the raft
    const pos = this.raft.body.pos.clone().addScaledVector(this.dir, ahead).addScaledVector(side, across).setY(0.25);
    const k = pickKind();
    const body = this.world.floaters.addBody(this.describe(k), pos);
    this.items.push({ kind: k.kind, body, loot: k.loot() });
  }

  update() {
    const floaters = this.world.floaters;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (!floaters.bodies.includes(it.body)) { this.items.splice(i, 1); continue; }   // evicted
      _rel.subVectors(it.body.pos, this.raft.body.pos).setY(0);
      if (_rel.length() > DROP && _rel.dot(this.dir) < 0) {
        floaters.remove(it.body);   // meshes and materials are shared: nothing to dispose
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
