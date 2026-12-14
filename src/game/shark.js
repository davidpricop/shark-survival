import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TILE } from './raft.js';

// Placeholder shark (procedural, about 3.3 m) and its behaviour: it circles the raft with
// the dorsal fin out, now and then picks an edge tile and bites it until the tile breaks
// or a spear drives it off; anyone in the water becomes the target instead.
const TURN = 1.7;   // rad/s
const _g = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

function paint(geo, colorAt) {
  const p = geo.attributes.position, a = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { colorAt(p.getY(i), c); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

function fin(points, depth) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

function sharkMeshes(patch) {
  const top = new THREE.Color(0x56636f), belly = new THREE.Color(0xd8dbd4);
  const skin = (y, c) => c.lerpColors(belly, top, THREE.MathUtils.smoothstep(y, -0.2, 0.04));
  const prof = [[0, -1.65], [0.1, -1.5], [0.2, -1.2], [0.3, -0.7], [0.36, -0.2], [0.38, 0.2], [0.34, 0.7], [0.24, 1.15], [0.12, 1.45], [0, 1.62]];
  const body = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 14)
    .rotateZ(-Math.PI / 2).scale(1, 0.95, 0.82).toNonIndexed();   // head towards +x
  const dorsal = fin([[0.35, 0.25], [-0.25, 0.25], [-0.2, 0.95]], 0.05);
  // pectorals: out to each side and angled down
  const pecL = fin([[0.55, 0], [0.15, 0], [-0.05, 0.75]], 0.03).rotateX(Math.PI / 2 + 0.35).translate(0, -0.18, 0.22);
  const pecR = fin([[0.55, 0], [0.15, 0], [-0.05, 0.75]], 0.03).rotateX(-Math.PI / 2 - 0.35).translate(0, -0.18, -0.22);
  const parts = [body, dorsal, pecL, pecR].map((g) => paint(g, (y, c) => (g === body ? skin(y, c) : c.copy(top))));
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  patch(material);
  const tailGeo = paint(fin([[0.05, 0.06], [-0.55, 0.72], [-0.3, 0.02], [-0.45, -0.42], [0.05, -0.06]], 0.04), (y, c) => c.copy(top));
  // lower jaw: a flattened wedge hinged under the head, pale like the belly
  const jawGeo = paint(new THREE.ConeGeometry(0.2, 0.62, 10).rotateZ(-Math.PI / 2).scale(1, 0.32, 0.9).translate(0.31, 0, 0), (y, c) => c.copy(belly));
  const eye = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.15 });
  patch(eye);
  const eyes = [1, -1].map((s) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), eye); m.position.set(1.22, 0.07, s * 0.165); return m; });
  return { body: new THREE.Mesh(mergeGeometries(parts), material), tail: new THREE.Mesh(tailGeo, material), jaw: new THREE.Mesh(jawGeo, material), eyes };
}

export class Shark {
  constructor(world, raft) {
    const m = sharkMeshes(world.patchMaterial);
    this.root = new THREE.Group();
    this.tailPivot = new THREE.Group();
    this.tailPivot.position.x = -1.5;
    this.tailPivot.add(m.tail);
    this.jawPivot = new THREE.Group();
    this.jawPivot.position.set(0.95, -0.17, 0);
    this.jawPivot.add(m.jaw);
    this.root.add(m.body, this.tailPivot, this.jawPivot, ...m.eyes);
    this.jawOpen = 0;
    this.chomp = 0;
    world.scene.add(this.root);
    this.raft = raft;
    this.pos = raft.body.pos.clone().add(new THREE.Vector3(16, -0.6, 4));
    this.heading = 0;
    this.speed = 3;
    this.state = 'circle';
    this.timer = 45;          // first visit to the raft
    this.hp = 3;
    this.angle = 0;
    this.target = null;
    this.cool = 0;
    this.phase = 0;
    this.flinch = 0;
  }

  get biting() { return this.state === 'bite'; }
  // on its way to bite something: the HUD points at it and the drone rises
  get attacking() { return this.state === 'approach' || this.state === 'bite' || this.state === 'hunt'; }

  hit() {
    this.hp--;
    this.flinch = 0.4;
    if (this.hp <= 0) { this.state = 'flee'; this.timer = 25; }
    else if (this.state === 'bite') { this.state = 'circle'; this.timer = 20 + Math.random() * 15; }
  }

  update(dt, { water, player, biteRaft, bitePlayer }) {
    const raft = this.raft, rp = raft.body.pos;
    const R = 7 + Math.sqrt(raft.size) * TILE;
    let speed = 3, depth = 0.55, snap = false;
    this.cool -= dt;
    this.flinch = Math.max(0, this.flinch - dt);
    if (player.inWater && this.state !== 'flee') this.state = 'hunt';
    else if (!player.inWater && this.state === 'hunt') { this.state = 'circle'; this.timer = 12; }
    if ((this.state === 'approach' || this.state === 'bite') && !raft.tiles.has(`${this.target.tile.i},${this.target.tile.j}`)) {
      this.state = 'circle'; this.timer = 30;
    }

    if (this.state === 'circle') {
      this.angle += (dt * 3) / R;
      _g.set(rp.x + Math.cos(this.angle) * R, 0, rp.z + Math.sin(this.angle) * R);
      if ((this.timer -= dt) <= 0) {
        const edges = raft.edges();
        this.target = edges[Math.floor(Math.random() * edges.length)];
        this.state = 'approach';
      }
    } else if (this.state === 'approach' || this.state === 'bite') {
      const t = this.target;
      raft.toWorld(raft.cellCenter(t.tile.i, t.tile.j, _c).addScaledVector(t.dir, TILE / 2 + 1.5), _g);
      speed = 4.5;
      if (this.state === 'approach' && _d.subVectors(_g, this.pos).setY(0).length() < 1) { this.state = 'bite'; this.timer = 9; }
      if (this.state === 'bite') {
        snap = true;
        depth = 0.35;
        const chomp = (this.chomp -= dt) <= 0;
        if (chomp) this.chomp = 0.75;
        if (biteRaft(t.tile, 13 * dt, chomp) || (this.timer -= dt) <= 0) { this.state = 'circle'; this.timer = 35 + Math.random() * 25; }
      }
    } else if (this.state === 'hunt') {
      _g.copy(player.pos);
      speed = 5;
      depth = THREE.MathUtils.clamp(water - player.pos.y + 0.4, 0.6, 8);
      if (this.pos.distanceTo(player.pos) < 1.8 && this.cool <= 0) { bitePlayer(30); this.cool = 2.5; }
    } else {   // flee
      _g.subVectors(this.pos, rp).setY(0).normalize().multiplyScalar(60).add(rp);
      speed = 6;
      if ((this.timer -= dt) <= 0) { this.state = 'circle'; this.timer = 30; this.hp = 3; }
    }

    // steer towards the goal (biting: hold the spot, facing the tile)
    _d.subVectors(_g, this.pos).setY(0);
    if (snap) {
      this.pos.x += (_g.x - this.pos.x) * Math.min(1, dt * 4);
      this.pos.z += (_g.z - this.pos.z) * Math.min(1, dt * 4);
      raft.toWorld(raft.cellCenter(this.target.tile.i, this.target.tile.j, _c), _c);
      _d.subVectors(_c, this.pos).setY(0);
      speed = 0;
    }
    const want = Math.atan2(-_d.z, _d.x), dh = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
    this.heading += snap ? dh * Math.min(1, dt * 5) : THREE.MathUtils.clamp(dh, -TURN * dt, TURN * dt);
    this.speed += (speed - this.speed) * Math.min(1, dt * 2);
    if (this.flinch > 0) this.speed = -2;
    this.pos.x += Math.cos(this.heading) * this.speed * dt;
    this.pos.z -= Math.sin(this.heading) * this.speed * dt;
    this.pos.y += THREE.MathUtils.clamp(water - depth - this.pos.y, -1.5 * dt, 1.5 * dt);

    // pose: body follows the heading, the tail beats faster with speed, biting shakes
    this.phase += dt * (2.5 + Math.abs(this.speed) * 1.6 + (snap ? 9 : 0));
    this.root.position.copy(this.pos);
    this.root.rotation.set(snap ? Math.sin(this.phase * 1.3) * 0.25 : 0, this.heading + Math.sin(this.phase) * 0.06, 0);
    this.tailPivot.rotation.y = Math.sin(this.phase) * 0.45;
    // the jaw gapes while biting (snapping with each chomp) and when closing in on a swimmer
    const near = this.state === 'hunt' && this.pos.distanceTo(player.pos) < 4;
    const gape = snap ? 0.25 + 0.3 * Math.max(0, Math.sin(this.chomp * 8.4)) : near ? 0.5 : 0.04;
    this.jawOpen += (gape - this.jawOpen) * Math.min(1, dt * 10);
    this.jawPivot.rotation.z = -this.jawOpen;
  }
}
