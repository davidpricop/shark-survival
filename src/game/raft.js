import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';
import { worldMaterials, boardGeometry, logGeometry, ropeGeometry, NAIL_SPAN } from './materials.js';

// The raft: a grid of 1.5 m foundations (seven boards nailed across two bark logs, all
// photoscanned surfaces) that floats as one rigid body on the ocean (Ultra-Water floaters,
// four buoyancy cells per tile). The body origin stays at the tiles' centroid, so building
// or losing tiles rebuilds the body and shifts the local frame: onShift(shift) and
// onRebuild() tell whoever depends on it. Tiles below half strength show it: two boards
// gone, one sagging, the rest darker.
export const TILE = 1.5;
export const THICK = 0.3;
export const TILE_HP = 100;
export const MAX_TILES = 36;
export const COST = { wood: 2, plastic: 1 };
export const REPAIR_COST = { wood: 1 };
const DENSITY = 420;   // kg/m3, logs and planks
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const key = (i, j) => `${i},${j}`;

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _up = new THREE.Vector3(), _m = new THREE.Matrix4();
const _r = new THREE.Vector3(), _t = new THREE.Vector3(), _m3 = new THREE.Matrix3(), _m3t = new THREE.Matrix3();
const Y = new THREE.Vector3(0, 1, 0);

const BOARDS = 7, BOARD_T = 0.055, GAP = 0.016, LOG_R = 0.11, ROPE_R = 0.011, VARIANTS = 4;
const variantOf = (i, j) => (((i * 73856093) ^ (j * 19349663)) >>> 0) % VARIANTS;

// One foundation, built like a pallet: boards along x on top (each a different plank of
// the photo, none quite straight or the same shade), two wet logs along z underneath where
// the photo's nail rows fall, and a rope stitched over the boards along each log. Variants
// keep the deck from repeating. Broken: two boards gone, one snapped, one sagging, the
// rope hanging slack where they were.
function tileParts(variant, broken) {
  let s = 9 + variant * 7919;
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const bands = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let k = bands.length - 1; k > 0; k--) { const r = Math.floor(rand() * (k + 1)); [bands[k], bands[r]] = [bands[r], bands[k]]; }
  const w = TILE / BOARDS, top = THICK / 2, boards = [], logs = [], ropes = [];
  const gone = (k) => broken && (k === 2 || k === 4);
  for (let k = 0; k < BOARDS; k++) {
    const zc = (k + 0.5) * w - TILE / 2, tint = (0.78 + 0.22 * rand()) * (broken ? 0.62 : 1), flip = rand() < 0.5;
    const dy = (rand() - 0.5) * 0.007, yaw = (rand() - 0.5) * 0.012, len = TILE * (0.985 - 0.015 * rand()), dx = (rand() - 0.5) * 0.014;
    if (gone(k)) {
      if (k === 2) {   // what is left of a snapped board, its torn end pointing up
        boards.push(boardGeometry(0.58, w - GAP, BOARD_T, bands[k], flip, { tint: tint * 0.9, ends: 0.5 })
          .rotateZ(0.2).translate(-TILE / 2 + 0.3, top - BOARD_T / 2 - 0.02, zc));
      }
      continue;
    }
    const g = boardGeometry(len, w - GAP, BOARD_T, bands[k], flip, { tint }).rotateY(yaw).translate(dx, top - BOARD_T / 2 + dy, zc);
    if (broken && k === 3) g.rotateX(0.07).translate(0, -0.025, 0);
    boards.push(g);
  }
  for (const [n, sx] of [-1, 1].entries()) {
    const x = sx * NAIL_SPAN / 2;
    logs.push(logGeometry(TILE * 0.995, LOG_R * (0.94 + 0.12 * rand()), variant * 2 + n, 14, 0.62).rotateX(Math.PI / 2)
      .translate(x, top - BOARD_T - LOG_R + 0.012, 0));
    // the lashing: over each board, down through each gap
    const pts = [new THREE.Vector3(x, top - 0.07, -TILE / 2 + 0.012)];
    for (let k = 0; k < BOARDS; k++) {
      const zc = (k + 0.5) * w - TILE / 2;
      pts.push(new THREE.Vector3(x + (rand() - 0.5) * 0.03, gone(k) ? top - 0.07 - 0.03 * rand() : top + ROPE_R * 0.8, zc));
      if (k < BOARDS - 1) pts.push(new THREE.Vector3(x + (rand() - 0.5) * 0.012, top + ROPE_R * (gone(k) || gone(k + 1) ? -3 : 0.25), zc + w / 2));
    }
    pts.push(new THREE.Vector3(x, top - 0.07, TILE / 2 - 0.012));
    ropes.push(ropeGeometry(new THREE.CatmullRomCurve3(pts), ROPE_R, 44, 0.035, 5, 0.8 + 0.2 * rand()));
  }
  return { boards: mergeGeometries(boards), logs: mergeGeometries(logs), rope: mergeGeometries(ropes) };
}

export class Raft {
  constructor(world, startPos, current, tiles = null) {
    this.world = world;
    this.tiles = new Map();
    this.center = new THREE.Vector2();
    this.current = current.clone();
    this.mats = worldMaterials(world.patchMaterial);
    this.geo = {
      ok: Array.from({ length: VARIANTS }, (_, v) => tileParts(v, false)),
      broken: Array.from({ length: VARIANTS }, (_, v) => tileParts(v, true)),
    };
    this.body = null;
    this.onShift = null;
    this.onRebuild = null;
    this.heading = 0;
    const start = tiles ?? [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => ({ i, j, hp: TILE_HP }));
    for (const t of start) this.tiles.set(key(t.i, t.j), { i: t.i, j: t.j, hp: t.hp, broken: t.hp < TILE_HP / 2 });
    this.rebuild(startPos);

    const g0 = this.geo.ok[0];
    this.ghost = new THREE.Mesh(mergeGeometries([g0.boards, g0.logs, g0.rope]), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false }));
    this.ghost.matrixAutoUpdate = false;
    this.ghost.visible = false;
    world.scene.add(this.ghost);
  }

  rebuild(startPos) {
    const tiles = [...this.tiles.values()];
    const cx = tiles.reduce((a, t) => a + t.i, 0) / tiles.length, cz = tiles.reduce((a, t) => a + t.j, 0) / tiles.length;
    const shift = new THREE.Vector3((cx - this.center.x) * TILE, 0, (cz - this.center.y) * TILE);
    this.center.set(cx, cz);
    // one mesh, three groups: boards, logs, rope
    const lists = [[], [], []];
    for (const t of tiles) {
      const v = this.geo[t.broken ? 'broken' : 'ok'][variantOf(t.i, t.j)], dx = (t.i - cx) * TILE, dz = (t.j - cz) * TILE;
      lists[0].push(v.boards.clone().translate(dx, 0, dz));
      lists[1].push(v.logs.clone().translate(dx, 0, dz));
      lists[2].push(v.rope.clone().translate(dx, 0, dz));
    }
    const geo = mergeGeometries(lists.map((l) => mergeGeometries(l)), true);
    geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, [this.mats.planks, this.mats.barkWet, this.mats.rope]);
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
    this.onRebuild?.();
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

  // push the raft at a world point (N): the player's weight, bites
  applyForce(p, f, dt) {
    const b = this.body;
    b.vel.addScaledVector(f, dt / b.mass);
    _t.crossVectors(_r.subVectors(p, b.pos), f);
    _m3.setFromMatrix4(_m.makeRotationFromQuaternion(b.quat));
    _t.applyMatrix3(_m3t.copy(_m3).transpose()).multiply(b.invInertia).applyMatrix3(_m3);
    b.angVel.addScaledVector(_t, dt);
  }

  get size() { return this.tiles.size; }
  toLocal(p, out = new THREE.Vector3()) { return out.copy(p).sub(this.body.pos).applyQuaternion(_q.copy(this.body.quat).invert()); }
  toWorld(p, out = new THREE.Vector3()) { return out.copy(p).applyQuaternion(this.body.quat).add(this.body.pos); }
  cellOf(lx, lz) { return [Math.round(lx / TILE + this.center.x), Math.round(lz / TILE + this.center.y)]; }
  tileAt(lx, lz) { const [i, j] = this.cellOf(lx, lz); return this.tiles.get(key(i, j)) ?? null; }
  cellCenter(i, j, out = new THREE.Vector3()) { return out.set((i - this.center.x) * TILE, 0, (j - this.center.y) * TILE); }
  yaw() { return _e.setFromQuaternion(this.body.quat, 'YXZ').y; }
  tilt(out = new THREE.Quaternion()) { return out.setFromUnitVectors(Y, _up.copy(Y).applyQuaternion(this.body.quat)); }

  canPlace(i, j) {
    return this.tiles.size < MAX_TILES && !this.tiles.has(key(i, j)) && N4.some(([a, b]) => this.tiles.has(key(i + a, j + b)));
  }

  place(i, j) {
    this.tiles.set(key(i, j), { i, j, hp: TILE_HP, broken: false });
    this.rebuild();
  }

  repair(tile) {
    tile.hp = TILE_HP;
    if (tile.broken) { tile.broken = false; this.rebuild(); }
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
    if (tile.hp > 0 || this.tiles.size <= 1) {
      tile.hp = Math.max(tile.hp, 1);
      if (!tile.broken && tile.hp < TILE_HP / 2) { tile.broken = true; this.rebuild(); }
      return false;
    }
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

  // a translucent tile over cell (i, j): green when it can be built, red when not
  showGhost(i, j, ok) {
    if (i === null) { this.ghost.visible = false; return; }
    this.ghost.visible = true;
    this.ghost.material.color.set(ok ? 0x7cf2a0 : 0xff6a5c).multiplyScalar(4);
    const c = this.cellCenter(i, j);
    this.ghost.matrix.multiplyMatrices(this.mesh.matrixWorld, _m.makeTranslation(c.x, this.tiles.has(key(i, j)) ? 0.02 : 0.01, c.z));
  }

  save() { return [...this.tiles.values()].map(({ i, j, hp }) => ({ i, j, hp: Math.round(hp) })); }
}
