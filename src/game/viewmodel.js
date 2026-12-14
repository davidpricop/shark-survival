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

    // hook: a coil of rope and the grappling hook hanging from it
    this.hook = new THREE.Group();
    const coil = new THREE.Mesh(ropeGeometry(new Helix(0.07, 3.2, 0.045), 0.0105, 96, 0.03), m.rope);
    coil.rotation.set(0.25, 0.2, Math.PI / 2);   // loops seen edge-on, like a coil held in the hand
    this.hook.add(coil);
    this.hookHead = new THREE.Mesh(grappleGeometry(), m.metal);
    this.hookHead.position.set(-0.02, 0.0, -0.08);
    this.hookHead.rotation.set(-1.05, 0.3, 0.45);
    this.hookHead.scale.setScalar(0.8);
    this.hook.add(this.hookHead);
    this.hook.position.set(0.3, -0.3, -0.55);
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
    this.tool = 'hook';
    this.set('hook');
    this.bob = 0;
    this.stab = 0;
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
  update(dt, { moving, charge, hookOut, sunDir, worldCamera, underwater }) {
    if (moving) this.bob += dt * 9;
    const by = Math.sin(this.bob) * 0.012, bx = Math.cos(this.bob * 0.5) * 0.01;
    this.hook.position.copy(this.hookBase).add(_v.set(bx, by - charge * 0.05, charge * 0.14));
    this.hookHead.visible = !hookOut;
    this.stab = Math.max(0, this.stab - dt);
    const s = this.stab > 0 ? Math.sin((Math.PI * this.stab) / 0.28) : 0;
    this.spear.position.copy(this.spearBase).add(_v.set(bx, by, -s * 0.45));

    this.sun.position.copy(sunDir).applyQuaternion(_q.copy(worldCamera.quaternion).invert()).multiplyScalar(5);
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
