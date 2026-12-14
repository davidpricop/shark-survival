import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';

// The raft: a grid of 1.5 m foundations (logs + planks) that floats as one rigid body on
// the ocean (Ultra-Water floaters, four buoyancy cells per tile). The body origin is kept
// at the tiles' centroid, so building or losing tiles rebuilds the body and shifts the
// local frame; onShift(shift) tells whoever holds raft-local coordinates.
export const TILE = 1.5;
export const THICK = 0.3;
export const TILE_HP = 100;
export const MAX_TILES = 36;
export const COST = { wood: 2, plastic: 1 };
const DENSITY = 420;   // kg/m3, logs and planks
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const key = (i, j) => `${i},${j}`;

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _up = new THREE.Vector3(), _m = new THREE.Matrix4();
const Y = new THREE.Vector3(0, 1, 0);

function paint(geo, hex, k) {
  const c = new THREE.Color(hex).multiplyScalar(k), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

function tileGeometry() {
  let s = 9;
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const parts = [];
  for (const z of [-0.45, 0.45]) {   // two logs underneath
    parts.push(paint(new THREE.CylinderGeometry(0.11, 0.11, TILE * 0.98, 9).rotateZ(Math.PI / 2).translate(0, -THICK / 2 + 0.11, z), 0x5a3d26, 0.85 + 0.2 * rand()));
  }
  const N = 5, w = TILE / N;         // planks across the top
  for (let k = 0; k < N; k++) {
    parts.push(paint(new THREE.BoxGeometry(TILE * 0.98, 0.07, w - 0.02).translate(0, THICK / 2 - 0.035, (k + 0.5) * w - TILE / 2), 0xa47a4c, 0.8 + 0.35 * rand()));
  }
  return mergeGeometries(parts);
}

export class Raft {
  constructor(world, startPos, current) {
    this.world = world;
    this.tiles = new Map();
    this.center = new THREE.Vector2();
    this.current = current.clone();
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    world.patchMaterial(this.material);
    this.tileGeo = tileGeometry();
    this.body = null;
    this.onShift = null;
    this.heading = 0;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) this.tiles.set(key(i, j), { i, j, hp: TILE_HP });
    this.rebuild(startPos);

    this.ghost = new THREE.Mesh(this.tileGeo, new THREE.MeshBasicMaterial({ color: 0x7cf2a0, transparent: true, opacity: 0.45, depthWrite: false }));
    this.ghost.matrixAutoUpdate = false;
    this.ghost.visible = false;
    world.scene.add(this.ghost);
  }

  rebuild(startPos) {
    const tiles = [...this.tiles.values()];
    const cx = tiles.reduce((a, t) => a + t.i, 0) / tiles.length, cz = tiles.reduce((a, t) => a + t.j, 0) / tiles.length;
    const shift = new THREE.Vector3((cx - this.center.x) * TILE, 0, (cz - this.center.y) * TILE);
    this.center.set(cx, cz);
    const geo = mergeGeometries(tiles.map((t) => this.tileGeo.clone().translate((t.i - cx) * TILE, 0, (t.j - cz) * TILE)));
    geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.receiveShadow = true;
    mesh.layers.enable(REFLECT_LAYER);
    const samples = [];
    for (const t of tiles) for (const a of [-1, 1]) for (const b of [-1, 1]) {
      samples.push(new THREE.Vector3((t.i - cx) * TILE + a * TILE / 4, 0, (t.j - cz) * TILE + b * TILE / 4));
    }
    const desc = {
      object: mesh, size: geo.boundingBox.getSize(new THREE.Vector3()), samples, cellHeight: THICK,
      volume: tiles.length * TILE * TILE * THICK * 0.8, density: DENSITY, keep: true, drag: 1.6, angularDrag: 5,
    };
    if (!this.body) {
      this.body = this.world.floaters.addBody(desc, startPos, 0);
    } else {
      const old = this.body;
      this.body = this.world.floaters.replaceBody(old, desc);
      this.body.pos.add(shift.clone().applyQuaternion(this.body.quat));   // same world position for the old tiles
      this.body.updateWorld();
      old.object.geometry.dispose();
      this.onShift?.(shift);
    }
    this.body.current.copy(this.current);
    this.mesh = this.body.object;
    this.sync();
  }

  sync() {
    // hold the heading: waves may roll and pitch the raft but never turn it, so the
    // player's view doesn't rotate by itself (a big cause of motion sickness)
    const dy = this.heading - this.yaw();
    if (Math.abs(dy) > 1e-6) {
      this.body.quat.premultiply(_q.setFromAxisAngle(Y, dy)).normalize();
      this.body.updateWorld();
    }
    this.body.angVel.y = 0;
    this.mesh.position.copy(this.body.pos);
    this.mesh.quaternion.copy(this.body.quat);
    this.mesh.updateMatrixWorld();
  }

  get size() { return this.tiles.size; }
  toLocal(p, out = new THREE.Vector3()) { return out.copy(p).sub(this.body.pos).applyQuaternion(_q.copy(this.body.quat).invert()); }
  toWorld(p, out = new THREE.Vector3()) { return out.copy(p).applyQuaternion(this.body.quat).add(this.body.pos); }
  cellOf(lx, lz) { return [Math.round(lx / TILE + this.center.x), Math.round(lz / TILE + this.center.y)]; }
  tileAt(lx, lz) { const [i, j] = this.cellOf(lx, lz); return this.tiles.get(key(i, j)) ?? null; }
  cellCenter(i, j, out = new THREE.Vector3()) { return out.set((i - this.center.x) * TILE, 0, (j - this.center.y) * TILE); }
  yaw() { return _e.setFromQuaternion(this.body.quat, 'YXZ').y; }
  // the raft's roll and pitch without its heading
  tilt(out = new THREE.Quaternion()) { return out.setFromUnitVectors(Y, _up.copy(Y).applyQuaternion(this.body.quat)); }

  canPlace(i, j) {
    return this.tiles.size < MAX_TILES && !this.tiles.has(key(i, j)) && N4.some(([a, b]) => this.tiles.has(key(i + a, j + b)));
  }

  place(i, j) {
    this.tiles.set(key(i, j), { i, j, hp: TILE_HP });
    this.rebuild();
  }

  // tiles with open water on at least one side, and that side's outward direction
  edges() {
    const out = [];
    for (const t of this.tiles.values()) for (const [a, b] of N4) {
      if (!this.tiles.has(key(t.i + a, t.j + b))) out.push({ tile: t, dir: new THREE.Vector3(a, 0, b) });
    }
    return out;
  }

  // returns true when the tile broke off; pieces cut off from the rest drift away too
  damage(tile, amount) {
    tile.hp -= amount;
    if (tile.hp > 0 || this.tiles.size <= 1) { tile.hp = Math.max(tile.hp, 1); return false; }
    this.tiles.delete(key(tile.i, tile.j));
    const keep = this.largestPiece();
    for (const k of [...this.tiles.keys()]) if (!keep.has(k)) this.tiles.delete(k);
    this.rebuild();
    return true;
  }

  largestPiece() {
    const seen = new Set();
    let best = new Set();
    for (const start of this.tiles.keys()) {
      if (seen.has(start)) continue;
      const piece = new Set([start]), stack = [start];
      seen.add(start);
      while (stack.length) {
        const [i, j] = stack.pop().split(',').map(Number);
        for (const [a, b] of N4) {
          const k = key(i + a, j + b);
          if (this.tiles.has(k) && !seen.has(k)) { seen.add(k); piece.add(k); stack.push(k); }
        }
      }
      if (piece.size > best.size) best = piece;
    }
    return best;
  }

  showGhost(i, j, ok) {
    if (i === null) { this.ghost.visible = false; return; }
    this.ghost.visible = true;
    this.ghost.material.color.set(ok ? 0x7cf2a0 : 0xff6a5c);
    const c = this.cellCenter(i, j);
    this.ghost.matrix.multiplyMatrices(this.mesh.matrixWorld, _m.makeTranslation(c.x, 0.01, c.z));
  }
}
