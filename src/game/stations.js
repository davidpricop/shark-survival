import * as THREE from 'three';
import { THICK, TILE } from './raft.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';
import { assets } from './assets.js';
import { worldMaterials, boardGeometry, logGeometry } from './materials.js';

// Things built on a foundation that keep working on their own: the solar still turns sea
// water into drinking water in the sun, the fishing line catches fish (it has to hang
// over open water, so it goes on an edge). Each holds up to two portions; a marker floats
// over it when something is ready.
export const STATIONS = {
  still: { name: 'Destilador solar', cost: { plastic: 2, wood: 1 }, every: 55, max: 2, gives: 'water', verb: 'Recoger agua', icon: 'water', edge: false },
  rod: { name: 'Sedal de pesca', cost: { wood: 2, plastic: 1 }, every: 70, max: 2, gives: 'food', verb: 'Recoger pescado', icon: 'food', edge: true },
};
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ICON = {
  water: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
  food: 'M3 12c3-5 9-6 14-2l4-3v10l-4-3c-5 4-11 3-14-2z',
};

// a round badge with a line icon, always the same size on screen
function badge(path, color) {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(6, 18, 26, 0.72)';
  g.beginPath(); g.arc(N / 2, N / 2, N / 2 - 6, 0, Math.PI * 2); g.fill();
  g.strokeStyle = color; g.lineWidth = 4;
  g.beginPath(); g.arc(N / 2, N / 2, N / 2 - 6, 0, Math.PI * 2); g.stroke();
  g.translate(N / 2 - 36, N / 2 - 36); g.scale(3, 3);
  g.lineWidth = 2; g.lineJoin = g.lineCap = 'round';
  g.stroke(new Path2D(path));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false });
}
function marker(material) {
  const s = new THREE.Sprite(material);
  s.scale.setScalar(0.085);
  s.renderOrder = 10;
  return s;
}
const _c = new THREE.Vector3(), _v = new THREE.Vector3();

export class Stations {
  constructor(world, raft) {
    this.raft = raft;
    this.group = new THREE.Group();
    this.group.matrixAutoUpdate = false;
    world.floaters.scene.add(this.group);   // with the floaters, so it casts their sharp shadows
    this.list = new Map();   // 'i,j' -> { type, i, j, t, stored, mesh, ready }
    const w = worldMaterials(world.patchMaterial);
    this.mat = {
      planks: w.planks,
      bark: w.bark,
      rope: w.rope,
      sheet: w.sheet,
      line: new THREE.LineBasicMaterial({ color: new THREE.Color(0xdddddd).multiplyScalar(2) }),
      water: badge(ICON.water, '#7fd4ff'),
      fish: badge(ICON.food, '#ffc37a'),
    };
    this.world = world;
    // the badges are drawn with the water, after its surface (see Fx), riding on the raft
    this.badges = new THREE.Group();
    this.badges.matrixAutoUpdate = false;
    world.waterScene.add(this.badges);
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
    mesh.traverse((o) => { if (o.isMesh) { o.layers.enable(REFLECT_LAYER); o.receiveShadow = true; } });
    this.group.add(mesh);
    this.badges.add(s.ready);
    this.list.set(`${i},${j}`, s);
    this.layout();
    return s;
  }

  // a plastic sheet tented over a board frame; the condensate runs into a gallon bottle
  stillMesh() {
    const g = new THREE.Group(), m = this.mat;
    const frame = [0, 1, 2, 3].map((k) => boardGeometry(0.86, 0.09, 0.05, k + 2, k % 2 === 1)
      .rotateY((k * Math.PI) / 2).translate(Math.sin((k * Math.PI) / 2) * 0.39, 0.025, Math.cos((k * Math.PI) / 2) * 0.39));
    g.add(new THREE.Mesh(mergeGeometries(frame), m.planks));
    g.add(new THREE.Mesh(new THREE.ConeGeometry(0.56, 0.36, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.23, 0), m.sheet));
    // four sticks from the corners to the top hold the sheet up
    const apex = new THREE.Vector3(0, 0.43, 0), up = new THREE.Vector3(0, 1, 0);
    const poles = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz], k) => {
      const foot = new THREE.Vector3(sx * 0.4, 0.05, sz * 0.4), d = apex.clone().sub(foot), len = d.length() + 0.06;
      return logGeometry(len, 0.013, k + 11, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.normalize())).translate((foot.x + apex.x) / 2, (foot.y + apex.y) / 2, (foot.z + apex.z) / 2);
    });
    g.add(new THREE.Mesh(mergeGeometries(poles), m.bark));
    const bottle = assets.models.plastic_bottle_gallon.clone(true);
    bottle.position.set(0.5, 0, 0.12);
    bottle.rotation.y = -0.6;
    g.add(bottle);
    const ready = marker(m.water);
    g.userData.ready = ready;
    return g;
  }

  rodMesh() {
    const g = new THREE.Group(), m = this.mat;
    g.add(new THREE.Mesh(logGeometry(0.7, 0.065, 5, 10).translate(0, 0.35, 0), m.bark));
    const rod = new THREE.Mesh(logGeometry(2.2, 0.024, 9, 8).translate(0, 1.1, 0), m.bark);
    rod.position.y = 0.55;
    rod.rotation.x = 0.95;   // leaning out over the water (+z is outwards)
    g.add(rod);
    const tip = new THREE.Vector3(0, 0.55 + Math.cos(0.95) * 2.2, Math.sin(0.95) * 2.2);
    const lg = new THREE.BufferGeometry().setFromPoints([tip, new THREE.Vector3(tip.x, -1.6, tip.z)]);
    g.add(new THREE.Line(lg, m.line));
    const ready = marker(m.fish);
    g.userData.ready = ready;
    return g;
  }

  // after the raft changes: move with the centroid, face the rods outwards, drop what lost its tile
  layout() {
    for (const [k, s] of this.list) {
      if (!this.raft.tiles.has(k)) { this.group.remove(s.mesh); this.badges.remove(s.ready); this.list.delete(k); continue; }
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
    this.badges.matrix.copy(this.raft.mesh.matrixWorld);
    this.badges.matrixWorldNeedsUpdate = true;
    // unlit badges in an HDR scene: as bright as the daylight, so they read at any hour
    const level = this.world.sky.sunColor.y * 0.55 + 0.4;
    this.mat.water.color.setScalar(level);
    this.mat.fish.color.setScalar(level);
    for (const s of this.list.values()) {
      const def = STATIONS[s.type];
      if (s.stored < def.max && (s.t += dt) >= def.every) { s.t = 0; s.stored++; }
      s.ready.visible = s.stored > 0;
      s.ready.position.set(s.mesh.position.x, s.mesh.position.y + (s.type === 'still' ? 0.85 : 1.05) + Math.sin(time * 2.4) * 0.04, s.mesh.position.z);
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
