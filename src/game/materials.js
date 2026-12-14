import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assets } from './assets.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';

// Photoscanned surfaces (Poly Haven, CC0) and the shapes built with them: boards that each
// show one plank of the weathered_planks photo, bark logs and branches, twisted rope and a
// rusty grappling hook. worldMaterials(patch) gives copies with the ocean's underwater patch,
// viewMaterials() plain copies for the first-person scene.

// weathered_planks: 8 whole boards side by side in the photo (~114 of 1024 px each), grain
// along v; one repeat is ~1.9 m of board with two rows of nails, at v 0.30 and 0.71
const BOARD_U0 = 62 / 1024, BOARD_DU = 114 / 1024;
export const BOARD_M = 1.9;
const NAIL_V = 0.505;                      // half way between the nail rows
export const NAIL_SPAN = 0.41 * BOARD_M;   // metres between the rows: the logs go there
const BARK_M = 1.2, METAL_M = 0.5;         // metres of surface per texture repeat

const _a = new THREE.Vector3(), _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, -1);

// a board along x: one plank of the photo across its width, the grain along its length
export function boardGeometry(len, width, thick, band, flip = false) {
  const g = new THREE.BoxGeometry(len, thick, width);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const u0 = BOARD_U0 + (band % 8) * BOARD_DU + 0.005, du = BOARD_DU - 0.01;
  for (let i = 0; i < p.count; i++) {
    const ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    let a = nz > 0.5 ? (p.getY(i) / thick + 0.5) * 0.12 : p.getZ(i) / width + 0.5;   // across
    if (flip) a = 1 - a;
    const l = ny > 0.5 || nz > 0.5 ? p.getX(i) / BOARD_M : (p.getY(i) / thick) * 0.02;   // along the grain
    uv.setXY(i, u0 + a * du, NAIL_V + l);
  }
  return g;
}

// a log or branch along y with bark at its real scale; seed shifts the bark between pieces
export function logGeometry(len, r, seed = 0, radial = 14) {
  const g = new THREE.CylinderGeometry(r * 0.95, r, len, radial, 1);
  const uv = g.attributes.uv, k = (2 * Math.PI * r) / BARK_M, du = (seed * 0.371) % 1, dv = (seed * 0.613) % 1;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, du + uv.getX(i) * k, dv + uv.getY(i) * (len / BARK_M));
  return g;
}

// rope along a curve; the strands twist once every `lay` metres
export function ropeGeometry(curve, r, segs = 32, lay = 0.035) {
  const g = new THREE.TubeGeometry(curve, segs, r, 6, false);
  const uv = g.attributes.uv, k = curve.getLength() / lay;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k);
  return g;
}

// turns of rope around the y axis (a coil, or a lashing)
export class Helix extends THREE.Curve {
  constructor(radius, turns, rise) { super(); this.radius = radius; this.turns = turns; this.rise = rise; }
  getPoint(t, out = new THREE.Vector3()) {
    const a = t * this.turns * Math.PI * 2;
    return out.set(Math.cos(a) * this.radius, (t - 0.5) * this.rise, Math.sin(a) * this.radius);
  }
}

// three-pronged grappling hook, eye up, about 30 cm tall
export function grappleGeometry() {
  const parts = [
    new THREE.CylinderGeometry(0.013, 0.016, 0.26, 8).translate(0, 0.13, 0),
    new THREE.TorusGeometry(0.026, 0.0075, 6, 16).translate(0, 0.285, 0),
    new THREE.SphereGeometry(0.022, 10, 8).translate(0, 0.02, 0),
  ];
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
    const p0 = new THREE.Vector3(c * 0.01, 0.02, s * 0.01), p1 = new THREE.Vector3(c * 0.11, -0.035, s * 0.11), p2 = new THREE.Vector3(c * 0.135, 0.085, s * 0.135);
    parts.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p0, p1, p2), 12, 0.0085, 6, false));
    _a.subVectors(p2, p1).normalize();
    parts.push(new THREE.ConeGeometry(0.0105, 0.045, 6).applyQuaternion(_q.setFromUnitVectors(UP, _a)).translate(p2.x + _a.x * 0.02, p2.y + _a.y * 0.02, p2.z + _a.z * 0.02));
  }
  const g = mergeGeometries(parts);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (0.12 / METAL_M), uv.getY(i) * (0.3 / METAL_M));
  return g;
}

// the fishing knife from Poly Haven turned blade-forward (-z), handle centre at the origin
export function knifeObject(scale = 1) {
  const src = assets.models.fish_knife.clone(true);
  src.updateMatrixWorld(true);
  const hb = new THREE.Box3().setFromObject(src.getObjectByName('fish_knife_handle'));
  const bb = new THREE.Box3().setFromObject(src.getObjectByName('fish_knife_blade'));
  const hc = hb.getCenter(new THREE.Vector3()), dir = bb.getCenter(new THREE.Vector3()).sub(hc).normalize();
  src.position.sub(hc);
  const turn = new THREE.Group();
  turn.quaternion.setFromUnitVectors(dir, FWD);
  turn.add(src);
  const out = new THREE.Group();
  out.add(turn);
  out.scale.setScalar(scale);
  const hs = hb.getSize(new THREE.Vector3());
  out.userData.handleLength = Math.max(hs.x, hs.y, hs.z) * scale;
  return out;
}

let ropeMaps = null;
function ropeTextures() {
  if (ropeMaps) return ropeMaps;
  const N = 64, h = new Float32Array(N * N), col = new Uint8Array(N * N * 4), nor = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const s = ((x / N) * 3 + (y / N) * 2) % 1;   // three strands, twisting along u (the rope's length)
    h[y * N + x] = Math.pow(Math.sin(Math.PI * s), 0.7) * (0.9 + 0.1 * Math.sin((x / N) * Math.PI * 32 - (y / N) * Math.PI * 6));
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const hx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)], hy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    _a.set(-hx * 3, -hy * 3, 1).normalize();
    nor.set([(_a.x * 0.5 + 0.5) * 255, (_a.y * 0.5 + 0.5) * 255, (_a.z * 0.5 + 0.5) * 255, 255], i * 4);
    const k = 0.32 + 0.68 * h[i] + (Math.random() - 0.5) * 0.12;
    col.set([Math.min(255, 176 * k), Math.min(255, 150 * k), Math.min(255, 104 * k), 255], i * 4);
  }
  const make = (data, srgb) => {
    const t = new THREE.DataTexture(data, N, N);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return (ropeMaps = { map: make(col, true), normalMap: make(nor, false) });
}

function pbr(set, extra = {}) {
  return new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, aoMap: set.arm, roughnessMap: set.arm, metalnessMap: set.arm,
    roughness: 1, metalness: 1, ...extra,
  });
}

function build() {
  const t = assets.textures, rope = ropeTextures();
  return {
    planks: pbr(t.weathered_planks),
    planksWorn: pbr(t.weathered_planks, { color: new THREE.Color(0.55, 0.52, 0.5) }),
    bark: pbr(t.bark_willow),
    metal: pbr(t.rusty_metal),
    rope: new THREE.MeshStandardMaterial({ map: rope.map, normalMap: rope.normalMap, roughness: 0.95, metalness: 0 }),
    sheet: new THREE.MeshStandardMaterial({ color: 0xe4f2f6, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }),
  };
}

let worldSet = null, viewSet = null;
export function worldMaterials(patch) {
  if (!worldSet) {
    worldSet = build();
    for (const m of Object.values(worldSet)) patch(m);
    // the floating props: lit by the ocean, mirrored in the water, own floater shadows
    for (const [id, root] of Object.entries(assets.models)) {
      if (id === 'fish_knife') continue;   // only ever in the first-person view
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        o.layers.enable(REFLECT_LAYER);
        if (!o.material.userData.patched) { patch(o.material); o.material.userData.patched = true; }
      });
    }
  }
  return worldSet;
}
export function viewMaterials() { return (viewSet ??= build()); }
