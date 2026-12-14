import * as THREE from 'three';
import { viewMaterials, grappleGeometry, logGeometry, ropeGeometry, Helix, knifeObject } from './materials.js';

// What the player holds (hook or spear), made of the same photoscanned surfaces as the
// world. Drawn last, straight to the screen, with its own camera and lights, so it never
// clips into the deck or the waves. No arms until there are realistic ones.
const _v = new THREE.Vector3(), _q = new THREE.Quaternion();

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x2a4a5a, 1.4);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
    this.scene.add(this.hemi, this.sun);
    const m = viewMaterials();

    // hook: a coil of rope in the hand; its free end is tied to the ring of the grappling
    // hook, which is held up ready to throw with the prongs away from the hand
    this.hook = new THREE.Group();
    const coil = new THREE.Mesh(ropeGeometry(new Helix(0.07, 3.2, 0.045), 0.0105, 96, 0.03), m.rope);
    coil.rotation.set(0.25, 0.2, Math.PI / 2);   // loops seen edge-on, like a coil held in the hand
    this.hook.add(coil);
    const S = 0.85, EYE = 0.285 * S;   // the ring is 28.5 cm up the model from the prongs
    const ring = new THREE.Vector3(-0.035, 0.115, -0.03), out = new THREE.Vector3(-0.32, 0.72, -0.62).normalize();
    this.hookHead = new THREE.Group();   // the hook and the knot on it: hidden together while it is thrown
    const head = new THREE.Mesh(grappleGeometry(), m.metal);
    head.scale.setScalar(S);
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out.clone().negate());   // ring end towards the hand
    head.position.copy(ring).addScaledVector(out, EYE);
    const tail = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.005, 0.066, 0.01), new THREE.Vector3(0.0, 0.11, 0.02), ring);
    const knot = new THREE.Mesh(ropeGeometry(new Helix(0.016, 2.2, 0.03), 0.0085, 40, 0.02), m.rope);
    knot.position.copy(ring);
    knot.quaternion.copy(head.quaternion);
    this.hookHead.add(head, new THREE.Mesh(ropeGeometry(tail, 0.0105, 16, 0.03), m.rope), knot);
    this.hook.add(this.hookHead);
    this.hook.position.set(0.36, -0.34, -0.62);
    this.hookBase = this.hook.position.clone();

    // spear: a straight branch, the fishing knife wedged into its split end and lashed on
    this.spear = new THREE.Group();
    const SHAFT = 1.3;
    this.spear.add(new THREE.Mesh(logGeometry(SHAFT, 0.022, 3, 10).rotateX(-Math.PI / 2), m.bark));
    const knife = knifeObject(2.2);
    const hl = knife.userData.handleLength;
    knife.position.set(0, 0, -SHAFT / 2 - hl * 0.5 + 0.06);
    this.spear.add(knife);
    const lash = new THREE.Mesh(ropeGeometry(new Helix(0.027, 7, 0.075), 0.005, 140, 0.012), m.rope);
    lash.rotation.x = Math.PI / 2;
    lash.position.z = -SHAFT / 2 + 0.02;
    this.spear.add(lash);
    // held across the body so the blade is seen from the side, tip just below the crosshair
    this.spear.position.set(0.3, -0.3, -0.35);
    this.spear.rotation.set(0.18, 0.35, 0);
    this.spearBase = this.spear.position.clone();
    this.scene.add(this.hook, this.spear);
    this.spearRot = this.spear.rotation.clone();
    this.tool = 'hook';
    this.set('hook');
    this.bob = 0;
    this.stab = 0;
    this.time = 0;
    this.sway = new THREE.Vector2();
    addEventListener('resize', () => { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); });
  }

  // reflections from the world's sky, toned down: this scene has its own lights
  setEnvironment(env) {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.35;
  }

  set(tool) {
    this.tool = tool;
    this.hook.visible = tool === 'hook';
    this.spear.visible = tool === 'spear';
  }

  thrust() { this.stab = 0.28; }

  // sunDir: world direction to the sun; worldCamera: the game camera (for view-space light)
  // look: this frame's camera turn in touch pixels (the tool lags behind it, like something with weight)
  update(dt, { moving, charge, hookOut, sunDir, sunColor, worldCamera, underwater, look }) {
    this.time += dt;
    if (moving) this.bob += dt * 9;
    const k = Math.min(1, dt * 9), cl = THREE.MathUtils.clamp;
    this.sway.x += (cl(-(look?.x ?? 0) * 0.0035, -0.05, 0.05) - this.sway.x) * k;
    this.sway.y += (cl((look?.y ?? 0) * 0.0035, -0.04, 0.04) - this.sway.y) * k;
    const sx = this.sway.x, sy = this.sway.y, breath = Math.sin(this.time * 1.7) * 0.003;
    const by = Math.sin(this.bob) * 0.012 + breath + sy, bx = Math.cos(this.bob * 0.5) * 0.01 + sx;
    this.hook.position.copy(this.hookBase).add(_v.set(bx, by - charge * 0.05, charge * 0.14));
    this.hook.rotation.set(sy * 1.2 - charge * 0.25, sx * 1.5, sx * 1.8);
    this.hookHead.visible = !hookOut;
    this.stab = Math.max(0, this.stab - dt);
    const s = this.stab > 0 ? Math.sin((Math.PI * this.stab) / 0.28) : 0;
    this.spear.position.copy(this.spearBase).add(_v.set(bx, by, -s * 0.45));
    this.spear.rotation.set(this.spearRot.x + sy * 1.2, this.spearRot.y + sx * 1.5, sx * 1.2);

    this.sun.position.copy(sunDir).applyQuaternion(_q.copy(worldCamera.quaternion).invert()).multiplyScalar(5);
    if (sunColor) { const m = Math.max(sunColor.x, sunColor.y, sunColor.z, 1e-3); this.sun.color.setRGB(sunColor.x / m, sunColor.y / m, sunColor.z / m); }
    this.hemi.intensity = underwater ? 0.55 : 1.4;
    this.hemi.color.set(underwater ? 0x4fa3a8 : 0xcfe6ff);
    this.sun.intensity = underwater ? 0.4 : 2.2 * Math.max(0.15, sunDir.y + 0.2);
  }

  render(renderer) {
    renderer.setRenderTarget(null);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
