import * as THREE from 'three';

// What the player holds (hook or spear). Drawn last, straight to the screen, with its own
// camera and lights, so it never clips into the deck or the waves.
const _v = new THREE.Vector3(), _q = new THREE.Quaternion();

// a right hand and forearm, hand at the origin, the arm running down, right and back
function makeArm(skin, sleeve) {
  const g = new THREE.Group(), d = new THREE.Vector3(0.45, -0.55, 0.7).normalize();
  const align = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10).scale(1, 0.8, 1.15), skin);
  const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.3, 4, 10), skin);
  fore.quaternion.copy(align);
  fore.position.copy(d).multiplyScalar(0.21);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.24, 12), sleeve);
  cuff.quaternion.copy(align);
  cuff.position.copy(d).multiplyScalar(0.47);
  g.add(hand, fore, cuff);
  return g;
}

export class ViewModel {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x2a4a5a, 1.4);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
    this.scene.add(this.hemi, this.sun);
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5634, roughness: 0.8 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xb9c1c7, roughness: 0.45, metalness: 0.3 });
    const rope = new THREE.MeshStandardMaterial({ color: 0xc2ab7e, roughness: 0.95 });

    // hook: a coil of rope in the hand and the three-pronged hook on it
    this.hook = new THREE.Group();
    this.hook.add(new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.028, 8, 18).rotateY(Math.PI / 2), rope));
    this.hookHead = new THREE.Group();
    this.hookHead.add(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6).translate(0, 0.1, 0), metal));
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3, p = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.1, 5).translate(0, 0.05, 0), metal);
      p.rotation.set(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9);
      this.hookHead.add(p);
    }
    this.hookHead.position.set(-0.02, 0.05, -0.06);
    this.hookHead.rotation.set(-0.9, 0, 0.35);
    this.hookHead.scale.setScalar(0.75);
    this.hook.add(this.hookHead);
    this.hook.position.set(0.3, -0.3, -0.55);
    this.hookBase = this.hook.position.clone();

    // spear: a long shaft with a lashed metal point, pointing ahead
    this.spear = new THREE.Group();
    this.spear.add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.5, 8).rotateX(-Math.PI / 2), wood));
    this.spear.add(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.22, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.86), metal));
    this.spear.position.set(0.26, -0.3, -0.2);
    this.spear.rotation.set(0.08, 0.06, 0);
    this.spearBase = this.spear.position.clone();

    const skin = new THREE.MeshStandardMaterial({ color: 0xc89272, roughness: 0.75 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x3c5868, roughness: 0.9 });
    const hookArm = makeArm(skin, sleeve);
    hookArm.position.set(0.02, -0.03, 0.03);
    this.hook.add(hookArm);
    const spearArm = makeArm(skin, sleeve);
    spearArm.position.set(0, -0.035, 0.18);
    this.spear.add(spearArm);
    this.scene.add(this.hook, this.spear);
    this.tool = 'hook';
    this.set('hook');
    this.bob = 0;
    this.stab = 0;
    addEventListener('resize', () => { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); });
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
