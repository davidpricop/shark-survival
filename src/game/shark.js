import * as THREE from 'three';
import { TILE } from './raft.js';
import { REFLECT_LAYER } from '../ocean/OceanWorld.js';
import { assets } from './assets.js';

// The great white: "Female Great White Shark - Rigged, 9 Animations" by Animal Animator
// (CC-BY 4.0), about 4.5 m, with swim, bite and turn clips. Behaviour: it circles the raft
// with the dorsal fin out, now and then picks an edge tile and bites it until the tile
// breaks or a spear drives it off; anyone in the water becomes the target instead.
const TURN = 1.7;   // rad/s
const CLIP = { cruise: 'WS_Swim_Cruise_MouthClosed_Loop', fast: 'WS_Swim_Fast_Loop', bite: 'WS_Attack_Bite', turn: 'WS_Turn_Left_Loop' };
const _g = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

// The download is unlit (Sketchfab's shadeless mode): give the skin real shading and the
// ocean's underwater patch, then turn the model so its head points along +x (the code's
// forward) with the centre of gravity at the origin.
function prepare(world) {
  const { scene, animations } = assets.shark;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const old = o.material;
    // wet skin; the painted texture is pale for a lit material, so it is toned down
    o.material = new THREE.MeshStandardMaterial({ map: old.map, color: 0x8b9298, roughness: 0.33, metalness: 0, side: THREE.DoubleSide });
    world.patchMaterial(o.material);
    old.dispose();
    o.castShadow = false;
    o.receiveShadow = true;
    o.frustumCulled = false;   // the clips bend it well outside its bind-pose bounds
    o.layers.enable(REFLECT_LAYER);
  });
  scene.updateMatrixWorld(true);
  const cog = (scene.getObjectByName('COG_28') ?? scene).getWorldPosition(new THREE.Vector3());
  const headBone = scene.getObjectByName('head_4');
  const head = headBone ? headBone.getWorldPosition(new THREE.Vector3()) : cog.clone().add(new THREE.Vector3(0, 0, 1));
  const turn = new THREE.Group();
  turn.rotation.y = -Math.atan2(-(head.z - cog.z), head.x - cog.x);
  scene.position.sub(cog);
  turn.add(scene);
  turn.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(turn, true);
  const clips = Object.fromEntries(animations.map((c) => [c.name, c]));
  return { root: turn, mixer: new THREE.AnimationMixer(scene), clips, snout: box.max.x, fin: box.max.y };
}

export class Shark {
  constructor(world, raft) {
    const m = prepare(world);
    this.root = new THREE.Group();
    this.root.add(m.root);
    this.mixer = m.mixer;
    this.clips = m.clips;
    this.snout = m.snout;                     // metres from the centre to the tip of the snout
    this.cruiseDepth = Math.max(0.45, m.fin - 0.2);    // the tip of the dorsal fin cuts the surface, the back stays under
    this.action = null;
    this.play(CLIP.cruise, 0);
    world.floaters.scene.add(this.root);   // with the floaters, so it casts their sharp shadows
    this.raft = raft;
    this.pos = raft.body.pos.clone().add(new THREE.Vector3(16, -0.6, 4));
    this.head = this.pos.clone();             // snout end, for reach and splashes
    this.heading = 0;
    this.speed = 3;
    this.state = 'circle';
    this.timer = 45;          // first visit to the raft
    this.hp = 3;
    this.angle = 0;
    this.target = null;
    this.cool = 0;
    this.phase = 0;
    this.flinch = 0;
    this.chomp = 0;
  }

  get biting() { return this.state === 'bite'; }
  // on its way to bite something: the HUD points at it and the drone rises
  get attacking() { return this.state === 'approach' || this.state === 'bite' || this.state === 'hunt'; }

  play(name, fade = 0.4) {
    const clip = this.clips[name] ?? this.clips[CLIP.cruise] ?? Object.values(this.clips)[0];
    if (!clip) return null;
    const act = this.mixer.clipAction(clip);
    if (this.action !== act) {
      act.reset().play();
      if (this.action && fade > 0) act.crossFadeFrom(this.action, fade, false);
      else if (this.action) this.action.stop();
      this.action = act;
    }
    return act;
  }

  hit() {
    this.hp--;
    this.flinch = 0.6;
    if (this.hp <= 0) { this.state = 'flee'; this.timer = 25; }
    else if (this.state === 'bite') { this.state = 'circle'; this.timer = 20 + Math.random() * 15; }
  }

  update(dt, { water, player, biteRaft, bitePlayer }) {
    const raft = this.raft, rp = raft.body.pos;
    const R = 8 + Math.sqrt(raft.size) * TILE;
    let speed = 3, depth = this.cruiseDepth, snap = false;
    this.cool -= dt;
    this.flinch = Math.max(0, this.flinch - dt);
    if (player.inWater && this.state !== 'flee') this.state = 'hunt';
    else if (!player.inWater && this.state === 'hunt') { this.state = 'circle'; this.timer = 12; }
    if ((this.state === 'approach' || this.state === 'bite') && !raft.tiles.has(`${this.target.tile.i},${this.target.tile.j}`)) {
      this.state = 'circle'; this.timer = 30;
    }

    if (this.state === 'circle') {
      this.angle += (dt * 3) / R;
      _g.set(rp.x + Math.cos(this.angle) * R, 0, rp.z + Math.sin(this.angle) * R);
      if ((this.timer -= dt) <= 0) {
        const edges = raft.edges();
        this.target = edges[Math.floor(Math.random() * edges.length)];
        this.state = 'approach';
      }
    } else if (this.state === 'approach' || this.state === 'bite') {
      const t = this.target;
      // hold with the snout a little over the edge of the tile
      raft.toWorld(raft.cellCenter(t.tile.i, t.tile.j, _c).addScaledVector(t.dir, TILE / 2 + this.snout - 0.3), _g);
      speed = 4.5;
      if (this.state === 'approach' && _d.subVectors(_g, this.pos).setY(0).length() < 1) { this.state = 'bite'; this.timer = 9; }
      if (this.state === 'bite') {
        snap = true;
        depth = 0.3;
        const chomp = (this.chomp -= dt) <= 0;
        if (chomp) this.chomp = 0.75;
        if (biteRaft(t.tile, 13 * dt, chomp) || (this.timer -= dt) <= 0) { this.state = 'circle'; this.timer = 35 + Math.random() * 25; }
      }
    } else if (this.state === 'hunt') {
      _g.copy(player.pos);
      speed = 5;
      depth = THREE.MathUtils.clamp(water - player.pos.y + 0.3, 0.5, 8);
      if (this.head.distanceTo(player.pos) < 1.3 && this.cool <= 0) { bitePlayer(30); this.cool = 2.5; }
    } else {   // flee
      _g.subVectors(this.pos, rp).setY(0).normalize().multiplyScalar(60).add(rp);
      speed = 6;
      if ((this.timer -= dt) <= 0) { this.state = 'circle'; this.timer = 30; this.hp = 3; }
    }

    // steer towards the goal (biting: hold the spot, facing the tile)
    _d.subVectors(_g, this.pos).setY(0);
    if (snap) {
      this.pos.x += (_g.x - this.pos.x) * Math.min(1, dt * 4);
      this.pos.z += (_g.z - this.pos.z) * Math.min(1, dt * 4);
      raft.toWorld(raft.cellCenter(this.target.tile.i, this.target.tile.j, _c), _c);
      _d.subVectors(_c, this.pos).setY(0);
      speed = 0;
    }
    const want = Math.atan2(-_d.z, _d.x), dh = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
    this.heading += snap ? dh * Math.min(1, dt * 5) : THREE.MathUtils.clamp(dh, -TURN * dt, TURN * dt);
    this.speed += (speed - this.speed) * Math.min(1, dt * 2);
    if (this.flinch > 0) this.speed = -2;
    this.pos.x += Math.cos(this.heading) * this.speed * dt;
    this.pos.z -= Math.sin(this.heading) * this.speed * dt;
    this.pos.y += THREE.MathUtils.clamp(water - depth - this.pos.y, -1.5 * dt, 1.5 * dt);
    this.head.set(Math.cos(this.heading), 0, -Math.sin(this.heading)).multiplyScalar(this.snout * 0.85).add(this.pos);

    // animation: cruising, fast swim when it means business, the bite clip on the raft or a
    // swimmer, a sharp turn away when speared; the clips beat faster with speed
    const nearSwimmer = this.state === 'hunt' && this.head.distanceTo(player.pos) < 3.5;
    let act;
    if (this.flinch > 0) act = this.play(CLIP.turn, 0.2);
    else if (snap || nearSwimmer) act = this.play(CLIP.bite, 0.3);
    else if (this.state === 'circle') act = this.play(CLIP.cruise);
    else act = this.play(CLIP.fast);
    if (act) act.timeScale = snap ? 1.15 : this.state === 'circle' ? 0.55 + Math.abs(this.speed) * 0.18 : 0.7 + Math.abs(this.speed) * 0.08;
    this.mixer.update(dt);

    this.phase += dt * 9;
    this.root.position.copy(this.pos);
    this.root.rotation.set(snap ? Math.sin(this.phase * 1.3) * 0.08 : 0, this.heading, 0);   // a shake on each bite
  }
}
