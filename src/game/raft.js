import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';

// The raft: a grid of 1.5 m foundations (two logs, five lashed planks) that floats as one
// rigid body on the ocean (Ultra-Water floaters, four buoyancy cells per tile). The body
// origin stays at the tiles' centroid, so building or losing tiles rebuilds the body and
// shifts the local frame: onShift(shift) and onRebuild() tell whoever depends on it.
// Tiles below half strength show it: two planks gone and the rest darkened.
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

function paint(geo, k) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) a[i] = k;
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

// weathered planks: grain lines, a few knots and speckle, drawn once on a canvas
function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#b48a5c';
  g.fillRect(0, 0, 512, 128);
  for (let k = 0; k < 80; k++) {
    const y0 = Math.random() * 128, amp = 1.5 + Math.random() * 4, f = 0.008 + Math.random() * 0.02, ph = Math.random() * 6;
    g.strokeStyle = `rgba(${55 + Math.random() * 30},${32 + Math.random() * 18},14,${0.07 + Math.random() * 0.2})`;
    g.lineWidth = 0.6 + Math.random() * 1.8;
    g.beginPath();
    for (let x = 0; x <= 512; x += 8) { const y = y0 + Math.sin(x * f + ph) * amp; if (x === 0) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke();
  }
  for (let k = 0; k < 4; k++) {
    const x = Math.random() * 512, y = 10 + Math.random() * 108, r = 4 + Math.random() * 6;
    const grd = g.createRadialGradient(x, y, 0, x, y, r * 1.8);
    grd.addColorStop(0, 'rgba(55,30,12,0.75)');
    grd.addColorStop(1, 'rgba(55,30,12,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.ellipse(x, y, r * 1.8, r, 0, 0, Math.PI * 2);
    g.fill();
  }
  const img = g.getImageData(0, 0, 512, 128);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 20; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function tileGeometry(broken) {
  let s = 9;
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const parts = [];
  for (const z of [-0.45, 0.45]) {   // two logs underneath
    parts.push(paint(new THREE.CylinderGeometry(0.11, 0.11, TILE * 0.98, 9).rotateZ(Math.PI / 2).translate(0, -THICK / 2 + 0.11, z), 0.55));
  }
  const N = 5, w = TILE / N, dim = broken ? 0.62 : 1;
  for (let k = 0; k < N; k++) {      // planks across the top
    if (broken && (k === 1 || k === 3)) continue;
    const g = new THREE.BoxGeometry(TILE * 0.98, 0.07, w - 0.025).translate(0, THICK / 2 - 0.035, (k + 0.5) * w - TILE / 2);
    if (broken && k === 2) g.rotateX(0.08).translate(0, -0.03, 0);
    parts.push(paint(g, (0.78 + 0.3 * rand()) * dim));
  }
  for (const x of [-0.6, 0.6]) {     // rope lashings over the planks
    parts.push(paint(new THREE.BoxGeometry(0.05, 0.085, TILE * 0.97).translate(x, THICK / 2 - 0.03, 0), 0.85 * dim));
  }
  return mergeGeometries(parts);
}

export class Raft {
  constructor(world, startPos, current, tiles = null) {
    this.world = world;
    this.tiles = new Map();
    this.center = new THREE.Vector2();
    this.current = current.clone();
    this.material = new THREE.MeshStandardMaterial({ map: woodTexture(), vertexColors: true, roughness: 0.88, metalness: 0 });
    world.patchMaterial(this.material);
    this.geo = { ok: tileGeometry(false), broken: tileGeometry(true) };
    this.body = null;
    this.onShift = null;
    this.onRebuild = null;
    this.heading = 0;
    const start = tiles ?? [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => ({ i, j, hp: TILE_HP }));
    for (const t of start) this.tiles.set(key(t.i, t.j), { i: t.i, j: t.j, hp: t.hp, broken: t.hp < TILE_HP / 2 });
    this.rebuild(startPos);

    this.ghost = new THREE.Mesh(this.geo.ok, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false }));
    this.ghost.matrixAutoUpdate = false;
    this.ghost.visible = false;
    world.scene.add(this.ghost);
  }

  rebuild(startPos) {
    const tiles = [...this.tiles.values()];
    const cx = tiles.reduce((a, t) => a + t.i, 0) / tiles.length, cz = tiles.reduce((a, t) => a + t.j, 0) / tiles.length;
    const shift = new THREE.Vector3((cx - this.center.x) * TILE, 0, (cz - this.center.y) * TILE);
    this.center.set(cx, cz);
    const geo = mergeGeometries(tiles.map((t) => (t.broken ? this.geo.broken : this.geo.ok).clone().translate((t.i - cx) * TILE, 0, (t.j - cz) * TILE)));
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
