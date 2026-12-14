// Adapted from Ultra-Water's src/main.js (MIT, (c) 2026 Humpalumps, see LICENSE here):
// renderer, FFT ocean, sky, island, buoyancy and post chain, without the demo's GUI, HUD,
// GPU timers or orbit camera. The game owns the camera and calls preUpdate() then render().
import * as THREE from 'three';
import { OceanSim, defaultOceanParams } from './water/OceanSim.js';
import { OceanSurface } from './water/OceanSurface.js';
import { bakeShoreMap } from './water/shoreMap.js';
import { bakeWaterTextures } from './water/bakeTextures.js';
import { SkySystem } from './scene/sky.js';
import { createTerrain, heroRock } from './scene/terrain.js';
import { islandHeight } from './scene/islandHeight.js';
import { PlanarReflection } from './engine/PlanarReflection.js';
import { PostFX } from './engine/PostFX.js';
import { WaterQuery } from './water/WaterQuery.js';
import { UnderwaterPass } from './water/UnderwaterPass.js';
import { Spray } from './water/Spray.js';
import { MarineSnow } from './water/MarineSnow.js';
import { Floaters } from './scene/floaters.js';
import { FloaterShadow } from './scene/floaterShadow.js';
import { WaveCaustics } from './water/Caustics.js';

export const REFLECT_LAYER = 1;

export class OceanWorld {
  constructor({ mobile, ocean: oceanParams = {}, sun = {} }) {
    const renderer = new THREE.WebGLRenderer({
      antialias: false, depth: true, stencil: false, alpha: false, powerPreference: 'high-performance',
    });
    this.renderer = renderer;
    renderer.autoClear = false;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    // the water's vertex + fragment samplers together exceed the per-stage 16
    renderer.capabilities.maxTextures = renderer.getContext().getParameter(WebGL2RenderingContext.MAX_COMBINED_TEXTURE_IMAGE_UNITS);
    // only affects what is drawn straight to the screen (the tool in the player's hand)
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.prepend(renderer.domElement);

    this.mobile = mobile;
    this.quality = mobile
      ? { resolution: 0.8, msaa: 2, reflections: true, reflectionScale: 0.35, autoResolution: true }   // starts sharp, settles where the phone holds 60 fps
      : { resolution: 1, msaa: 4, reflections: true, reflectionScale: 0.5, autoResolution: true };   // a laptop's graphics may need less, too
    this.camera = new THREE.PerspectiveCamera(65, 1, 0.5, 80000);

    const sky = this.sky = new SkySystem(renderer);
    Object.assign(sky.params, { elevation: 34, azimuth: 205, ...sun });
    // the surf rock as a dome in the bake, as in the demo
    const shore = bakeShoreMap(islandHeight, 1800, 512, (x, z) => {
      const q = ((x - heroRock.x) ** 2 + (z - heroRock.z) ** 2) / (8.5 * 8.5);
      return q < 1 ? 4 * (1 - q) : -Infinity;
    });
    const tex = bakeWaterTextures(renderer);
    const ocean = this.ocean = new OceanSim(renderer, { ...defaultOceanParams(), ...oceanParams });
    const caustics = this.caustics = new WaveCaustics(renderer, ocean);
    const floatShadow = this.floatShadow = new FloaterShadow();
    const surface = this.surface = new OceanSurface(ocean, shore, sky, floatShadow.uniforms);
    surface.uniforms.uFoamTex.value = tex.foam;

    const scene = this.scene = new THREE.Scene();
    scene.environment = sky.cube;
    scene.add(sky.background);
    const terrain = this.terrain = createTerrain({
      sky, caustics: caustics.uniforms, floatShadow: floatShadow.uniforms, water: surface.uniforms,
      absorption: surface.uniforms.uAbsorption.value, reflectionLayer: REFLECT_LAYER,
    });
    scene.add(terrain.group);
    surface.uniforms.uRock.value.set(heroRock.x, heroRock.z, 8.5, 0);
    this.patchMaterial = terrain.patchProp;

    const sunLight = this.sunLight = new THREE.DirectionalLight(0xffffff, Math.PI);
    sunLight.castShadow = true;
    const sm = mobile ? 2048 : 4096;   // only the far island uses it
    sunLight.shadow.mapSize.set(sm, sm);
    Object.assign(sunLight.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 10, far: 5000 });
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.6;
    scene.add(sunLight, sunLight.target);
    surface.uniforms.uShadowMatrix.value = terrain.uniforms.uSunShadowMatrix.value = sunLight.shadow.matrix;
    surface.uniforms.uShadowBias.value = 0.05 / (sunLight.shadow.camera.far - sunLight.shadow.camera.near);

    this.query = new WaterQuery(renderer, surface, 512);
    this.floaters = new Floaters({ scene, heightAt: islandHeight, patchMaterial: terrain.patchProp });
    this.underwater = new UnderwaterPass(surface, this.camera, caustics.uniforms);
    this.camWater = 0;
    this.submerged = false;
    this.wasSubmerged = false;
    this.uwComp = 1;
    this.look = { underwater: 0.55, exposure: 1 };
    this.extraCount = 0;
    this.shadowFocus = null;   // { center, radius, bias }: where the sharp floater shadows go (the raft)

    this.reflection = new PlanarReflection(REFLECT_LAYER);
    surface.uniforms.uReflMatrix.value = this.reflection.textureMatrix;
    this.emptyReflection = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.emptyReflection.needsUpdate = true;

    this.waterScene = new THREE.Scene();
    // surf spray only happens on the island's shore, far from the raft: few emitters, hidden
    this.spray = new Spray(surface, shore, [...terrain.shoreRocks, { x: heroRock.x, z: heroRock.z, r: 8.5 }], 2000);
    this.spray.params.amount = 0;
    this.snow = new MarineSnow(surface);
    this.waterScene.add(surface.mesh, this.spray.mesh, this.spray.splash, this.spray.rockSplash, this.snow.mesh);

    this.post = new PostFX(renderer);
    this.post.params.bloomStrength = mobile ? 0 : 0.05;
    this.post.params.bloomThreshold = 1.5;

    this.hdrRT = null;
    this.sunDirty = true;
    this.elapsed = 0;
    this.auto = { n: -240, missed: 0, clean: 0, top: this.quality.resolution, cap30: false };
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  makeTargets() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.hdrRT?.dispose();
    this.hdrRT = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType, samples: this.quality.msaa, generateMipmaps: false,
      depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.FloatType),
    });
    const su = this.surface.uniforms;
    su.uSceneColor.value = this.hdrRT.texture;
    su.uSceneDepth.value = this.hdrRT.depthTexture;
    su.uResolution.value.copy(size);
    this.reflection.scale = this.quality.reflectionScale;
    this.reflection.setSize(size.x, size.y);
    this.post.setSize(size.x, size.y);
    this.underwater.setSize(size.x, size.y);
  }

  resize() {
    const { renderer, camera } = this;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * this.quality.resolution);
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    // about 95 degrees across: wide landscape phones don't get a stretched, dizzying view
    const d = THREE.MathUtils;
    camera.fov = d.clamp(2 * d.radToDeg(Math.atan(Math.tan(d.degToRad(47.5)) / camera.aspect)), 50, 70);
    camera.updateProjectionMatrix();
    this.makeTargets();
  }

  applySun() {
    const { sky, sunLight } = this;
    sky.update();
    sunLight.position.copy(sky.sunDir).multiplyScalar(2000);
    sunLight.color.setRGB(sky.sunColor.x, sky.sunColor.y, sky.sunColor.z).multiplyScalar(1 / Math.max(sky.sunColor.x, 1e-4));
    sunLight.intensity = Math.PI * Math.max(sky.sunColor.x, 1e-4);
    this.renderer.shadowMap.needsUpdate = true;
    this.sunDirty = false;
  }

  // water height at query slot i of the last completed read (1-3 frames old)
  waterAt(i) { return this.query.resultCount > i ? this.query.result[i * 4] : 0; }

  // physics first, so the game can put the camera where the raft is this frame
  preUpdate(dt) {
    this.floaters.ingest(this.query, this.extraCount);
    this.floaters.step(dt);
  }

  // extra: world points whose water height the game reads back with waterAt(); extra[0]
  // must be the camera (underwater test)
  render(dt, extra) {
    const { renderer, camera, floaters, query, post } = this, su = this.surface.uniforms;
    this.elapsed += dt;
    if (this.sunDirty) this.applySun();
    camera.updateMatrixWorld();
    if (query.resultCount > 0) this.camWater = query.result[0];

    this.floatShadow.update(renderer, floaters.scene, floaters.bodies, this.sky.sunDir, this.shadowFocus);
    for (let i = 0; i < 8; i++) {   // water entries -> ripple rings
      const e = floaters.impacts[i], age = e ? floaters.time - e.t : 1e9;
      su.uImpact.value[i].set(e?.x ?? 0, e?.z ?? 0, age, age < 30 ? e.amp : 0);
      su.uImpactSize.value[i] = e?.size ?? 1;
    }
    this.ocean.update(dt);
    this.caustics.update(this.sky.sunDir);
    this.surface.update(camera, this.elapsed % 3600);
    this.spray.update();
    this.extraCount = extra.length;
    query.submit(floaters.collectPoints(extra), floaters.count, floaters.layout, this.elapsed);

    const camY = camera.position.y, cw = this.camWater;
    const submerged = camY < cw - 0.3, nearSurface = camY < cw + 1.2;
    su.uCamSide.value = camY > cw + 0.5 ? -1 : camY < cw - 0.5 ? 1 : 0;
    this.snow.update(camera, this.hdrRT.height, nearSurface);
    this.uwComp += ((submerged ? this.look.underwater : 1) - this.uwComp) * Math.min(1, dt * 3);
    post.params.exposure = this.look.exposure * this.uwComp;
    // water on the lens for a few seconds after surfacing
    post.params.droplets = this.wasSubmerged && !submerged ? 1 : submerged ? 0 : Math.max(0, post.params.droplets - dt / 5);
    this.wasSubmerged = this.submerged = submerged;

    if (this.quality.reflections && !submerged) {
      this.reflection.render(renderer, this.scene, camera);
      su.uReflection.value = this.reflection.target.texture;
    } else su.uReflection.value = this.emptyReflection;

    renderer.setRenderTarget(this.hdrRT);
    renderer.setClearColor(0x000000, 1);
    renderer.clear(true, true, false);
    renderer.render(this.scene, camera);

    su.uShadowMap.value = this.sunLight.shadow.map.depthTexture;
    this.hdrRT.resolveDepthBuffer = nearSurface;   // only the underwater pass needs depth with water
    renderer.render(this.waterScene, camera);
    this.hdrRT.resolveDepthBuffer = true;

    let frame = this.hdrRT.texture;
    if (nearSurface) frame = this.underwater.render(renderer, this.hdrRT, camY < cw - 0.8);
    post.render(frame, dt);
  }

  // phones: hold 60 fps by stepping resolution down (judged over 2 s windows, a frame over
  // 20 ms is a missed vsync) and back up when frames are clean; at the floor, cap to 30
  autoResolution(ms) {
    const a = this.auto, q = this.quality;
    if (ms > 250) return;
    if (++a.n <= 0) return;
    if (ms > (a.cap30 ? 40 : 20)) a.missed++;
    if (a.n < 120 || a.cap30) return;
    const r = q.resolution, miss = a.missed / a.n;
    a.n = a.missed = 0;
    if (miss > 0.04) {
      a.clean = 0;
      // a level that could not hold is never tried again: no cycling between two sizes
      if (r > 0.5) {   // far from holding: bigger steps, so a slow machine gets there in seconds
        const to = Math.max(0.5, r - (miss > 0.6 ? 0.15 : miss > 0.25 ? 0.1 : 0.05));
        a.top = Math.min(a.top, to);
        this.setResolution(to);
      }
      else if (miss > 0.25) a.cap30 = true;
    } else if (miss <= 0.01 && ++a.clean >= 3 && r < a.top) {
      a.clean = 0;
      this.setResolution(r + 0.05);
    }
  }

  setResolution(r) {
    this.quality.resolution = Math.round(r * 20) / 20;
    this.resize();
    this.auto.n = -60;   // the resize hitches; let it settle
  }
}
