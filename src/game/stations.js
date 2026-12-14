import * as THREE from 'three';
import { THICK, TILE } from './raft.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';

// Things built on a foundation that keep working on their own: the solar still turns sea
// water into drinking water in the sun, the fishing line catches fish (it has to hang
// over open water, so it goes on an edge). Each holds up to two portions; a marker floats
// over it when something is ready.
export const STATIONS = {
  still: { name: 'Destilador solar', cost: { plastic: 2, wood: 1 }, every: 55, max: 2, gives: 'water', verb: 'Recoger agua', icon: 'water', edge: false },
  rod: { name: 'Sedal de pesca', cost: { wood: 2, plastic: 1 }, every: 70, max: 2, gives: 'food', verb: 'Recoger pescado', icon: 'food', edge: true },
};
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const _c = new THREE.Vector3(), _v = new THREE.Vector3();

export class Stations {
  constructor(world, raft) {
    this.raft = raft;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    world.scene.add(this.group);
    this.list = new Map();   // 'i,j' -> { type, i, j, t, stored, mesh, ready }
    const lit = (o) => { const m = new THREE.MeshStandardMaterial(o); world.patchMaterial(m); return m; };
    this.mat = {
      wood: lit({ color: 0x8a6440, roughness: 0.85 }),
      dark: lit({ color: 0x2e2620, roughness: 0.9 }),
      glass: lit({ color: 0xcfe9f2, roughness: 0.08, metalness: 0.1 }),
      line: new THREE.LineBasicMaterial({ color: new THREE.Color(0xdddddd).multiplyScalar(2) }),
      water: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4cc3ff).multiplyScalar(5) }),
      fish: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa24c).multiplyScalar(5) }),
    };
    raft.onRebuild = () => this.layout();
  }

  // the open side of a tile, or null
  openSide(i, j) {
    for (const [a, b] of N4) if (!this.raft.tiles.has(`${i + a},${j + b}`)) return [a, b];
    return null;
  }

  canPlace(type, i, j) {
    const t = this.raft.tiles.get(`${i},${j}`);
    return !!t && !this.list.has(`${i},${j}`) && (!STATIONS[type].edge || !!this.openSide(i, j));
  }

  add(type, i, j, t = 0, stored = 0) {
    const mesh = type === 'still' ? this.stillMesh() : this.rodMesh();
    const s = { type, i, j, t, stored, mesh, ready: mesh.userData.ready };
    mesh.traverse((o) => { if (o.isMesh) o.layers.enable(REFLECT_LAYER); });
    this.group.add(mesh);
    this.list.set(`${i},${j}`, s);
    this.layout();
    return s;
  }

  stillMesh() {
    const g = new THREE.Group(), m = this.mat;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.8).translate(0, 0.05, 0), m.wood));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.1, 14).translate(0, 0.15, 0), m.dark));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.52, 0.42, 4).rotateY(Math.PI / 4).translate(0, 0.31, 0), m.glass));
    const ready = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10).scale(1, 1.35, 1), m.water);
    ready.position.y = 0.85;
    g.add(ready);
    g.userData.ready = ready;
    return g;
  }

  rodMesh() {
    const g = new THREE.Group(), m = this.mat;
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.7, 8).translate(0, 0.35, 0), m.wood));
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 2.2, 6).translate(0, 1.1, 0), m.dark);
    rod.position.y = 0.55;
    rod.rotation.x = 0.95;   // leaning out over the water (+z is outwards)
    g.add(rod);
    const tip = new THREE.Vector3(0, 0.55 + Math.cos(0.95) * 2.2, Math.sin(0.95) * 2.2);
    const lg = new THREE.BufferGeometry().setFromPoints([tip, new THREE.Vector3(tip.x, -1.6, tip.z)]);
    g.add(new THREE.Line(lg, m.line));
    const ready = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.26, 8).rotateZ(Math.PI / 2), m.fish);
    ready.position.y = 1.05;
    g.add(ready);
    g.userData.ready = ready;
    return g;
  }

  // after the raft changes: move with the centroid, face the rods outwards, drop what lost its tile
  layout() {
    for (const [k, s] of this.list) {
      if (!this.raft.tiles.has(k)) { this.group.remove(s.mesh); this.list.delete(k); continue; }
      this.raft.cellCenter(s.i, s.j, _c);
      s.mesh.position.set(_c.x, THICK / 2, _c.z);
      if (s.type === 'rod') {
        const side = this.openSide(s.i, s.j) ?? [0, 1];
        s.mesh.rotation.y = Math.atan2(side[0], side[1]);
        s.mesh.position.x += side[0] * TILE * 0.3;
        s.mesh.position.z += side[1] * TILE * 0.3;
      }
    }
  }

  update(dt, time) {
    this.group.matrix.copy(this.raft.mesh.matrixWorld);
    this.group.matrixWorldNeedsUpdate = true;
    for (const s of this.list.values()) {
      const def = STATIONS[s.type];
      if (s.stored < def.max && (s.t += dt) >= def.every) { s.t = 0; s.stored++; }
      s.ready.visible = s.stored > 0;
      s.ready.position.y = (s.type === 'still' ? 0.85 : 1.05) + Math.sin(time * 3) * 0.06;
      s.ready.rotation.y = time * 1.5;
    }
  }

  // the station under the crosshair, within reach
  lookAt(eye, fwd, reach = 4) {
    let best = null, bestT = reach;
    this.group.updateMatrixWorld(true);
    for (const s of this.list.values()) {
      s.mesh.getWorldPosition(_c);
      _c.y += 0.35;
      _v.subVectors(_c, eye);
      const t = _v.dot(fwd);
      if (t < 0 || t > bestT) continue;
      if (_v.addScaledVector(fwd, -t).length() < 0.6) { best = s; bestT = t; }
    }
    return best;
  }

  collect(s) {
    const n = s.stored;
    s.stored = 0;
    return { [STATIONS[s.type].gives]: n };
  }

  save() { return [...this.list.values()].map(({ type, i, j, t, stored }) => ({ type, i, j, t, stored })); }
}
