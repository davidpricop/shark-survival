import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Files the game loads before the world is built: photoscanned props and surfaces from
// Poly Haven (CC0) and the animated great white shark by Animal Animator (CC-BY 4.0),
// resized for phones by scripts/build-assets.ps1 into public/.
const MODELS = ['plastic_crate_03', 'plastic_jerrycan', 'plastic_bottle_gallon', 'Barrel_02', 'wooden_crate_02', 'lifebuoy', 'fish_knife'];
const TEXTURES = ['weathered_planks', 'bark_willow', 'rusty_metal'];
const MAPS = [['map', 'diff'], ['normalMap', 'nor_gl'], ['arm', 'arm']];   // arm = AO, roughness, metalness

export const assets = { models: {}, textures: {}, shark: null };   // shark: { scene, animations }

export async function loadAssets(onProgress) {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, done, total) => onProgress?.(done / total);
  const gltf = new GLTFLoader(manager);
  const tex = new THREE.TextureLoader(manager);
  const jobs = MODELS.map((id) => gltf.loadAsync(`models/${id}/${id}_1k.gltf`).then((g) => { assets.models[id] = g.scene; }));
  jobs.push(gltf.loadAsync('models/shark/scene.gltf').then((g) => { assets.shark = { scene: g.scene, animations: g.animations }; }));
  for (const id of TEXTURES) {
    const set = assets.textures[id] = {};
    for (const [slot, suffix] of MAPS) {
      jobs.push(tex.loadAsync(`textures/${id}/${id}_${suffix}_1k.jpg`).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 4;
        if (slot === 'map') t.colorSpace = THREE.SRGBColorSpace;
        set[slot] = t;
      }));
    }
  }
  await Promise.all(jobs);
  return assets;
}
