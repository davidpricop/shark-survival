import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assets } from './assets.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';

// Photoscanned surfaces (Poly Haven, CC0) and the shapes built with them: chamfered boards
// that each show one plank of the weathered_planks photo, bark logs and branches, twisted
// rope and a rusty grappling hook. Every shape carries a vertex colour (its tint: wet,
// worn, in the shade of a gap), which all these materials multiply in.
// worldMaterials(patch) gives copies with the ocean's underwater patch, viewMaterials()
// plain copies for the first-person scene.

// weathered_planks: 8 whole boards side by side in the photo (~114 of 1024 px each), grain
// along v; one repeat is ~1.9 m of board with two rows of nails, at v 0.30 and 0.71
const BOARD_U0 = 62 / 1024, BOARD_DU = 114 / 1024;
export const BOARD_M = 1.9;
const NAIL_V = 0.505;                      // half way between the nail rows
export const NAIL_SPAN = 0.41 * BOARD_M;   // metres between the rows: the logs go there
const BARK_M = 1.2, METAL_M = 0.5;         // metres of surface per texture repeat

const _a = new THREE.Vector3(), _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, -1);

// one flat tint for a whole geometry
export function shade(geo, k = 1) {
  const n = geo.attributes.position.count, a = new Float32Array(n * 3).fill(k);
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}

// A board along x: one plank of the photo across its width, the grain along its length.
// Chamfered top edges catch the light, the ends and underside are darker (dirt, damp).
export function boardGeometry(len, width, thick, band, flip = false, { tint = 1, chamfer = 0.007, ends = 0.72 } = {}) {
  const pos = [], nor = [], uvs = [], col = [], idx = [];
  const u0 = BOARD_U0 + (band % 8) * BOARD_DU + 0.005, du = BOARD_DU - 0.01;
  const W = width, T = thick, c = Math.min(chamfer, T * 0.3, W * 0.2), hl = len / 2, e = Math.min(0.14, len * 0.2);
  const xs = [-hl, -hl + e, hl - e, hl];
  const U = (a) => u0 + (flip ? 1 - a : a) * du, V = (x) => NAIL_V + x / BOARD_M;
  const vert = (x, y, z, n, u, v, k) => { pos.push(x, y, z); nor.push(n[0], n[1], n[2]); uvs.push(u, v); col.push(k, k, k); return pos.length / 3 - 1; };
  const tri = (a, b, d, n) => {   // wound to face n
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az, vx = pos[d * 3] - ax, vy = pos[d * 3 + 1] - ay, vz = pos[d * 3 + 2] - az;
    const f = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    if (f >= 0) idx.push(a, b, d); else idx.push(a, d, b);
  };
  const s = Math.SQRT1_2, w2 = W / 2, t2 = T / 2;
  // strips along the board: z0, y0 -> z1, y1, normal, texture position across, shade
  const strips = [
    [-w2 + c, t2, w2 - c, t2, [0, 1, 0], c / W, 1 - c / W, 1],
    [w2 - c, t2, w2, t2 - c, [0, s, s], 1 - c / W, 1, 0.9],
    [-w2, t2 - c, -w2 + c, t2, [0, s, -s], 0, c / W, 0.9],
    [w2, t2 - c, w2, -t2, [0, 0, 1], 0.04, 0.14, 0.62],
    [-w2, -t2, -w2, t2 - c, [0, 0, -1], 0.86, 0.96, 0.62],
    [w2, -t2, -w2, -t2, [0, -1, 0], 1, 0, 0.42],
  ];
  for (const [z0, y0, z1, y1, n, a0, a1, sh] of strips) {
    const row = xs.map((x, i) => {
      const k = tint * sh * (i === 0 || i === 3 ? ends : 1);
      return [vert(x, y0, z0, n, U(a0), V(x), k), vert(x, y1, z1, n, U(a1), V(x), k)];
    });
    for (let i = 0; i < 3; i++) { tri(row[i][0], row[i + 1][0], row[i + 1][1], n); tri(row[i][0], row[i + 1][1], row[i][1], n); }
  }
  const cap = [[-w2 + c, t2], [w2 - c, t2], [w2, t2 - c], [w2, -t2], [-w2, -t2], [-w2, t2 - c]];
  for (const sx of [-1, 1]) {   // sawn ends
    const n = [sx, 0, 0];
    const v = cap.map(([z, y]) => vert(sx * hl, y, z, n, U((z + w2) / W), V(sx * hl) + (y / T) * 0.012, tint * 0.5));
    for (let i = 1; i < 5; i++) tri(v[0], v[i], v[i + 1], n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// a log or branch along y with bark at its real scale; seed shifts the bark between pieces
export function logGeometry(len, r, seed = 0, radial = 14, tint = 1) {
  const g = new THREE.CylinderGeometry(r * 0.95, r, len, radial, 1);
  const uv = g.attributes.uv, k = (2 * Math.PI * r) / BARK_M, du = (seed * 0.371) % 1, dv = (seed * 0.613) % 1;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, du + uv.getX(i) * k, dv + uv.getY(i) * (len / BARK_M));
  g.clearGroups();
  return shade(g, tint);
}

// rope along a curve; the strands twist once every `lay` metres
export function ropeGeometry(curve, r, segs = 32, lay = 0.035, radial = 6, tint = 1) {
  const g = new THREE.TubeGeometry(curve, segs, r, radial, false);
  const uv = g.attributes.uv, k = curve.getLength() / lay;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k);
  return shade(g, tint);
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
  for (const p of parts) p.clearGroups();
  const g = mergeGeometries(parts);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (0.12 / METAL_M), uv.getY(i) * (0.3 / METAL_M));
  return shade(g, 1);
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
    col.set([Math.min(255, 150 * k), Math.min(255, 128 * k), Math.min(255, 92 * k), 255], i * 4);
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

// a soft round dot (white, alpha falling off): spray, markers, anything that must not be a square
let dot = null;
export function softDot() {
  if (dot) return dot;
  const N = 64, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), grd = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, N, N);
  return (dot = new THREE.CanvasTexture(c));
}

function pbr(set, extra = {}) {
  return new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, aoMap: set.arm, roughnessMap: set.arm, metalnessMap: set.arm,
    roughness: 1, metalness: 1, vertexColors: true, ...extra,
  });
}

function build() {
  const t = assets.textures, rope = ropeTextures();
  return {
    planks: pbr(t.weathered_planks, { normalScale: new THREE.Vector2(1.5, 1.5) }),
    bark: pbr(t.bark_willow),
    barkWet: pbr(t.bark_willow, { roughness: 0.42 }),   // what sits in the water
    metal: pbr(t.rusty_metal, { color: 0xb8aca4 }),      // the scan is a very orange rust
    rope: new THREE.MeshStandardMaterial({ map: rope.map, normalMap: rope.normalMap, roughness: 0.95, metalness: 0, vertexColors: true }),
    // clear plastic sheeting: mostly what it reflects
    sheet: new THREE.MeshStandardMaterial({ color: 0x7f949c, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }),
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
