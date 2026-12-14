import * as THREE from 'three';
import { OceanWorld } from '../ocean/OceanWorld.js';
import { Raft, THICK, COST } from './raft.js';
import { Player } from './player.js';
import { Debris } from './debris.js';
import { Hook } from './hook.js';
import { Shark } from './shark.js';
import { ViewModel } from './viewmodel.js';
import { Survival } from './survival.js';
import { Hud } from './hud.js';
import { Input } from './input.js';

const $ = (id) => document.getElementById(id);
const args = new URLSearchParams(location.search);
const mobile = args.has('mobile') || (!args.has('desktop') && matchMedia('(pointer: coarse)').matches);
if (!mobile) { $('helpTouch').hidden = true; $('helpDesk').hidden = false; }
// same rule as the CSS that shows the "rotate your phone" notice: the game is landscape only
const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');

// open sea west of the island (it shows on the horizon); the raft drifts on a slow current
const START = new THREE.Vector3(-1250, 0.2, 520);
const CURRENT = new THREE.Vector3(0.32, 0, -0.14);
const NAMES = { wood: 'madera', plastic: 'plástico', food: 'comida', water: 'agua' };
// water query slots: 0 camera (underwater test), 1 player, 2 shark, 3 hook

let world, raft, player, debris, hook, shark, vm, stats, hud, input;
let tool = 'hook', building = false, charge = 0, charging = false, armed = false;
let running = false, last = 0, frames = 0, fpsT = 0, odd = false;
const hand = new THREE.Vector3(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3();
const _o = new THREE.Vector3(), _dl = new THREE.Vector3(), _q = new THREE.Quaternion();

function boot() {
  // a calm sea (about 0.6 m significant height): light short-fetch chop and a faint, slow swell
  world = new OceanWorld({ mobile, ocean: { windSpeed: 4.5, fetchKm: 30, waveScale: 0.4, swellScale: 0.02, choppiness: 0.75 } });
  raft = new Raft(world, START, CURRENT);
  player = new Player(raft, world.camera);
  debris = new Debris(world, raft);
  hook = new Hook(world);
  shark = new Shark(world, raft);
  vm = new ViewModel();
  stats = new Survival();
  hud = new Hud();
  input = new Input($('touch'), $('joy'), $('joyKnob'));
  player.onFall = () => hud.toast('¡Al agua! Nada hasta el borde y pulsa Subir');
  // for debugging from the console; step(dt) advances one frame by hand
  window.game = { world, raft, player, debris, hook, shark, stats, input, hud, step: (dt) => tick(dt) };
  $('play').disabled = false;
  $('play').textContent = 'Jugar';
  requestAnimationFrame(loop);
}

$('play').onclick = () => {
  $('start').hidden = true;
  running = true;
  input.enabled = true;
  if (mobile) {
    try {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
        ?.then(() => screen.orientation?.lock?.('landscape')?.catch(() => {})).catch(() => {});
    } catch { /* iPhone Safari has no fullscreen for pages */ }
  } else {
    try { $('touch').requestPointerLock?.()?.catch?.(() => {}); } catch { /* ignore */ }
  }
};
$('again').onclick = () => location.reload();

function loop(now) {
  requestAnimationFrame(loop);
  if (portrait.matches) { last = 0; return; }   // paused behind "rotate your phone"
  if (world.auto.cap30 && (odd = !odd)) return;
  const ms = last ? now - last : 16;
  last = now;
  const dt = Math.min(ms / 1000, 0.1);
  if (running && world.quality.autoResolution) world.autoResolution(ms);
  tick(dt);
  frames++;
  if ((fpsT += dt) >= 0.5) { hud.fps(Math.round(frames / fpsT)); frames = 0; fpsT = 0; }
}

function tick(dt) {
  const inp = input.read();
  world.preUpdate(dt);
  raft.sync();
  player.update(dt, inp, world.waterAt(1));
  world.camera.updateMatrixWorld();
  player.forward(fwd);
  hand.set(0.3, -0.3, -0.5);
  world.camera.localToWorld(hand);
  if (running && !stats.dead) act(dt, inp);

  const reeling = running && tool === 'hook' && hook.out && inp.held.has('action') && !building;
  const delivered = hook.update(dt, { water: world.waterAt(3), reeling, hand, player: player.pos, debris });
  if (delivered?.length) collect(delivered);

  if (running) {
    debris.update();
    shark.update(dt, { water: world.waterAt(2), player, biteRaft, bitePlayer });
    stats.update(dt, player.headUnder);
    if (stats.dead) { running = false; input.enabled = false; hud.over(stats.cause); }
  }
  hud.stats(stats, player.inWater);
  hud.warn(running && shark.biting ? '¡El tiburón está mordiendo la balsa!' : '');
  hud.update(dt);
  vm.update(dt, {
    moving: Math.hypot(inp.move.x, inp.move.y) > 0.1, charge, hookOut: hook.out,
    sunDir: world.sky.sunDir, worldCamera: world.camera, underwater: world.submerged,
  });
  world.render(dt, [world.camera.position, player.pos, shark.pos, hook.out ? hook.pos : player.pos]);
  vm.render(world.renderer);
}

function act(dt, inp) {
  if (inp.taps.has('eat')) hud.toast(stats.eat() ? 'Comes algo' : stats.inv.food ? 'No tienes hambre' : 'No tienes comida');
  if (inp.taps.has('drink')) hud.toast(stats.drink() ? 'Bebes agua' : stats.inv.water ? 'No tienes sed' : 'No tienes agua');
  if (inp.taps.has('tool')) { tool = tool === 'hook' ? 'spear' : 'hook'; vm.set(tool); charge = 0; charging = armed = false; }
  if (inp.taps.has('build') && !player.inWater) building = !building;
  if (player.inWater) building = false;

  let action = tool === 'hook' ? (hook.out ? 'Recoger' : 'Lanzar') : 'Atacar', hint = '';
  if (building) {
    action = 'Colocar';
    const slot = buildSlot();
    if (slot) {
      const ok = stats.has(COST);
      raft.showGhost(slot[0], slot[1], ok);
      hint = ok ? 'Pulsa Colocar para añadir la casilla' : `Necesitas ${COST.wood} madera y ${COST.plastic} plástico`;
      if (ok && inp.taps.has('action')) { stats.spend(COST); raft.place(slot[0], slot[1]); hud.toast('Casilla añadida'); }
    } else {
      raft.showGhost(null);
      hint = 'Mira al agua junto al borde de la balsa';
    }
  } else {
    raft.showGhost(null);
    if (tool === 'hook' && !hook.out) {
      // a throw needs a fresh press: holding on after the hook comes back doesn't recharge
      if (inp.taps.has('action')) armed = true;
      const near = !charging && debris.nearest(player.pos, 3, fwd, 0.55);
      if (near) {
        action = 'Coger';
        if (inp.taps.has('action')) { debris.take(near); collect([near]); armed = false; }
      } else if (armed && inp.held.has('action')) {
        charging = true;
        charge = Math.min(1, charge + dt / 0.9);
        hint = 'Suelta para lanzar';
      } else if (charging) {
        hook.throw(hand, fwd, charge);
        charging = armed = false;
        charge = 0;
      } else hint = 'Mantén Lanzar para cargar el gancho';
    } else if (tool === 'hook') {
      hint = 'Mantén Recoger para traer el gancho';
    } else if (inp.taps.has('action')) {
      vm.thrust();
      tmp.subVectors(shark.pos, player.pos);
      if (tmp.length() < 3.6 && tmp.normalize().dot(fwd) > 0.55) {
        shark.hit();
        hud.toast(shark.hp > 0 ? '¡Le has dado!' : '¡El tiburón huye!');
      }
    }
  }
  if (player.inWater) hint = player.canClimb ? 'Pulsa Subir para volver a la balsa' : 'Nada hasta la balsa · mantén Bucear para sumergirte';
  hud.hint(hint);
  hud.controls({ tool, building, inWater: player.inWater, canClimb: player.canClimb, action, charge });
}

// the empty cell next to the raft that the player is looking at, if any
function buildSlot() {
  raft.toLocal(world.camera.position, _o);
  _dl.copy(fwd).applyQuaternion(_q.copy(raft.body.quat).invert());
  if (_dl.y > -0.05) return null;
  const t = (THICK / 2 - _o.y) / _dl.y;
  if (t < 0 || t > 8) return null;
  let x = _o.x + _dl.x * t, z = _o.z + _dl.z * t;
  // looking at the deck: carry on along the look to the first free cell past it
  const h = Math.hypot(_dl.x, _dl.z) || 1, sx = (_dl.x / h) * 0.25, sz = (_dl.z / h) * 0.25;
  for (let k = 0; k < 14; k++) {
    const [i, j] = raft.cellOf(x, z);
    if (!raft.tileAt(x, z)) return raft.canPlace(i, j) ? [i, j] : null;
    x += sx;
    z += sz;
  }
  return null;
}

function collect(items) {
  const got = {};
  for (const it of items) {
    for (const k in it.loot) got[k] = (got[k] ?? 0) + it.loot[k];
    const o = it.body.object;
    o.removeFromParent();
    o.geometry.dispose();
    o.material.dispose();
  }
  stats.add(got);
  hud.toast(Object.entries(got).map(([k, n]) => `+${n} ${NAMES[k]}`).join('   '));
}

function biteRaft(tile, amount) {
  raft.body.angVel.x += (Math.random() - 0.5) * 0.12;
  raft.body.angVel.z += (Math.random() - 0.5) * 0.12;
  const broke = raft.damage(tile, amount);
  if (broke) hud.toast('¡El tiburón ha arrancado una casilla!');
  return broke;
}

function bitePlayer(amount) {
  stats.damage(amount, 'el tiburón');
  hud.toast('¡Te ha mordido el tiburón!');
}

// let the loading text paint before the heavy bake
setTimeout(() => {
  try { boot(); } catch (e) {
    console.error(e);
    $('play').textContent = `Error: ${e.message}`;
  }
}, 60);
