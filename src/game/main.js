import * as THREE from 'three';
import { OceanWorld } from '../ocean/OceanWorld.js';
import { Raft, THICK, COST, REPAIR_COST, TILE_HP } from './raft.js';
import { Player } from './player.js';
import { Debris } from './debris.js';
import { Hook } from './hook.js';
import { Shark } from './shark.js';
import { ViewModel } from './viewmodel.js';
import { Survival } from './survival.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Fx } from './fx.js';
import { Stations, STATIONS } from './stations.js';
import { loadGame, saveGame, clearGame, loadSettings, saveSettings } from './save.js';
import { loadAssets } from './assets.js';
import { SHADOW_ONLY_LAYER } from '../ocean/scene/floaterShadow.js';

const $ = (id) => document.getElementById(id);
const args = new URLSearchParams(location.search);
const mobile = args.has('mobile') || (!args.has('desktop') && matchMedia('(pointer: coarse)').matches);
if (!mobile) { $('helpTouch').hidden = true; $('helpDesk').hidden = false; }
document.body.classList.toggle('desk', !mobile);
// same rule as the CSS that shows the "rotate your phone" notice: the game is landscape only
const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');

// open sea west of the island (it shows on the horizon); the raft drifts on a slow current
const START = new THREE.Vector3(-1250, 0.2, 520);
const CURRENT = new THREE.Vector3(0.32, 0, -0.14);
const PLAYER_KG = 75, SPEAR_REACH = 3.8;
const SUN = { elevation: +(args.get('sun') ?? 16), azimuth: +(args.get('az') ?? 205) };
const NAMES = { wood: 'madera', plastic: 'plástico', food: 'comida', water: 'agua' };
// water query slots: 0 camera (underwater test), 1 player, 2 shark, 3 hook

// first steps, one at a time; afterwards the panel shows the time survived
const GOALS = [
  { text: 'Mira un tablón cercano y pulsa <b>Coger</b>', done: () => tally.picked > 0 },
  { text: 'Mantén <b>Lanzar</b>: la línea de puntos marca dónde caerá el gancho', done: () => tally.hooked > 0 },
  { text: 'Reúne <b>4 de madera</b> y <b>2 de plástico</b>', done: () => stats.inv.wood >= 4 && stats.inv.plastic >= 2 },
  { text: 'Pulsa <b>Construir</b> y añade una casilla', done: () => raft.size >= 5 },
  { text: 'Construye un <b>destilador</b>: agua potable con el sol', done: () => hasStation('still') },
  { text: 'Pon un <b>sedal</b> en un borde: pescado sin esfuerzo', done: () => hasStation('rod') },
  { text: 'Si ataca el tiburón, pulsa <b>Golpear</b> cuando esté cerca', done: () => tally.repelled > 0 },
];
const tally = { picked: 0, hooked: 0, repelled: 0 };
const hasStation = (type) => [...stations.list.values()].some((s) => s.type === type);
const fmt = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

let world, raft, player, debris, hook, shark, vm, stats, hud, input, sound, fx, stations, body;
let tool = 'hook', building = false, pick = 'tile', charge = 0, charging = false, armed = false, autoSpear = false;
let running = false, paused = false, last = 0, frames = 0, fpsT = 0, odd = false;
let survived = 0, goal = 0, saveT = 0, wasAttacking = false, wasLocked = false, freedAt = -1e9;
const settings = loadSettings(), saved = loadGame();
const hand = new THREE.Vector3(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), _f = new THREE.Vector3();
const _o = new THREE.Vector3(), _dl = new THREE.Vector3(), _a = new THREE.Vector3(), _q = new THREE.Quaternion();
const _dk = new THREE.Vector3(), pickups = [];   // pickups: things on their way from the water to your hands

function boot() {
  // a calm sea (about 0.6 m significant height): light short-fetch chop and a faint, slow swell
  // and a low evening sun ahead: long shadows, relief on every board, a glitter path on the water
  world = new OceanWorld({
    mobile, ocean: { windSpeed: 4.5, fetchKm: 30, waveScale: 0.4, swellScale: 0.02, choppiness: 0.75 },
    sun: { elevation: SUN.elevation, azimuth: SUN.azimuth },
  });
  world.shadowFocus = { center: new THREE.Vector3(), radius: 5, bias: 0.05 };
  if (args.has('res')) { world.quality.autoResolution = false; world.setResolution(+args.get('res')); }   // ?res=2: fixed render scale, to inspect the look
  raft = new Raft(world, saved ? new THREE.Vector3(saved.raft.x, 0.2, saved.raft.z) : START, CURRENT, saved?.raft.tiles);
  sound = new Sound();
  sound.enabled = settings.sound;
  fx = new Fx(world);
  stations = new Stations(world, raft);
  for (const s of saved?.stations ?? []) if (raft.tiles.has(`${s.i},${s.j}`)) stations.add(s.type, s.i, s.j, s.t, s.stored);
  player = new Player(raft, world.camera);
  player.sens = settings.sens;
  body = shadowBody();
  world.floaters.scene.add(body);
  debris = new Debris(world, raft);
  hook = new Hook(world, fx, sound, deckAt);
  shark = new Shark(world, raft);
  vm = new ViewModel();
  vm.setEnvironment(world.scene.environment);
  stats = new Survival();
  if (saved) {
    Object.assign(stats, saved.stats);
    stats.inv = { ...stats.inv, ...saved.inv };
    survived = saved.time ?? 0;
    goal = saved.goal ?? 0;
  }
  hud = new Hud();
  input = new Input($('touch'), $('joy'), $('joyKnob'));
  player.onFall = () => { hud.toast('¡Al agua! Nada hasta el borde y pulsa Subir'); fx.splash(player.pos, 1); sound.splash(1); };
  // for debugging from the console; step(dt) advances one frame by hand
  window.game = { world, raft, player, debris, hook, shark, stats, input, hud, stations, sound, step: (dt) => tick(dt) };
  $('loadBar').hidden = true;
  $('play').disabled = false;
  $('play').textContent = saved ? 'Continuar' : 'Jugar';
  $('fresh').hidden = !saved;
  $('sens').value = settings.sens;
  $('soundBtn').textContent = `Sonido: ${settings.sound ? 'sí' : 'no'}`;
  requestAnimationFrame(loop);
}

$('play').onclick = () => {
  $('start').hidden = true;
  document.body.classList.add('playing');
  running = true;
  input.enabled = true;
  sound.start();
  if (mobile) {
    try {
      document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
        ?.then(() => screen.orientation?.lock?.('landscape')?.catch(() => {})).catch(() => {});
    } catch { /* iPhone Safari has no fullscreen for pages */ }
  } else {
    try { $('touch').requestPointerLock?.()?.catch?.(() => {}); } catch { /* ignore */ }
  }
};
$('fresh').onclick = () => { clearGame(); location.reload(); };
$('again').onclick = () => { clearGame(); location.reload(); };
$('pauseBtn').onclick = () => setPaused(true);
$('resume').onclick = () => { setPaused(false); lockMouse(); };
$('soundBtn').onclick = () => {
  settings.sound = !settings.sound;
  sound.setEnabled(settings.sound);
  $('soundBtn').textContent = `Sonido: ${settings.sound ? 'sí' : 'no'}`;
  saveSettings(settings);
};
$('sens').oninput = (e) => { settings.sens = +e.target.value; player.sens = settings.sens; saveSettings(settings); };
let sure = 0;
$('restart').onclick = () => {
  if (performance.now() - sure < 3000) { clearGame(); location.reload(); return; }
  sure = performance.now();
  $('restart').textContent = '¿Seguro? Pulsa otra vez';
  setTimeout(() => { $('restart').textContent = 'Empezar de cero'; }, 3000);
};
addEventListener('keydown', (e) => {
  // (some browsers also send the Esc that freed the mouse: that one has already paused the game)
  if (e.code === 'Escape' && running && performance.now() - freedAt > 400) { setPaused(!paused); if (!paused) lockMouse(); }
});
// mouse and keyboard: Esc (or anything else that frees the mouse) pauses, so the game never
// carries on with a pointer that no longer steers
document.addEventListener('pointerlockchange', () => {
  if (!mobile && running && !paused && !document.pointerLockElement && wasLocked) { freedAt = performance.now(); setPaused(true); }
  wasLocked = !!document.pointerLockElement;
});
function lockMouse() {
  if (mobile) return;
  try { $('touch').requestPointerLock?.()?.catch?.(() => {}); } catch { /* the browser wants a click first */ }
}
addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

function setPaused(p) {
  if (!running) return;
  paused = p;
  $('pause').hidden = !p;
  input.enabled = !p;
  if (p) {
    $('pauseInfo').textContent = `Llevas ${fmt(survived)} sobreviviendo. La partida se guarda sola.`;
    persist();
    try { document.exitPointerLock?.(); } catch { /* ignore */ }
  }
}

function persist() {
  if (!running || !stats || stats.dead) return;
  saveGame({
    raft: { tiles: raft.save(), x: raft.body.pos.x, z: raft.body.pos.z }, stations: stations.save(), inv: stats.inv,
    stats: { health: stats.health, food: stats.food, water: stats.water }, time: survived, goal,
  });
}

function loop(now) {
  requestAnimationFrame(loop);
  if (portrait.matches || paused) { last = 0; return; }   // paused behind "rotate your phone" or the menu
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
  world.shadowFocus.center.copy(raft.body.pos);   // sharp shadows on and around the raft
  world.shadowFocus.radius = Math.ceil(raft.body.radius + 2.5);
  player.update(dt, inp, world.waterAt(1));
  if (player.mode === 'raft') {   // your weight leans the raft a little (more when you land a jump)
    raft.toWorld(_a.set(player.local.x, THICK / 2, player.local.z), _a);
    raft.applyForce(_a, _f.set(0, -PLAYER_KG * 9.81 * (player.landed ? 6 : 1), 0), dt);
  }
  body.visible = player.mode === 'raft';
  body.position.set(player.pos.x, player.pos.y - 1.6, player.pos.z);
  body.rotation.y = player.yaw;
  world.camera.updateMatrixWorld();
  player.forward(fwd);
  hand.set(0.3, -0.3, -0.5);
  world.camera.localToWorld(hand);
  stations.update(dt, world.elapsed);
  if (running && !stats.dead) act(dt, inp);
  else hook.preview(null);

  const reeling = running && tool === 'hook' && hook.out && inp.held.has('action') && !building;
  const delivered = hook.update(dt, { water: world.waterAt(3), waterNear: world.waterAt(1), reeling, hand, player: player.pos, debris });
  if (delivered) {   // the hook is back in hand (empty or not)
    tally.hooked++;
    if (delivered.length) collect(delivered);
  }

  if (running) {
    survived += dt;
    debris.update(hook.carried);
    shark.update(dt, { water: world.waterAt(2), player, biteRaft, bitePlayer });
    stats.update(dt, player.headUnder);
    goals();
    if (stats.dead) { running = false; input.enabled = false; clearGame(); hud.over(stats.cause, fmt(survived)); try { document.exitPointerLock?.(); } catch { /* ignore */ } }
    if ((saveT += dt) > 10) { saveT = 0; persist(); }
    if (shark.attacking && !wasAttacking) hud.toast(player.inWater ? '¡El tiburón va a por ti!' : '¡Viene el tiburón!');
    wasAttacking = shark.attacking;
  }
  liftPickups(dt);
  fx.update(dt);
  sound.update(dt, player.mode === 'raft');
  sound.setUnderwater(world.submerged);
  sound.setTension(running && shark.attacking ? 1 : 0);
  hud.stats(stats, player.inWater);
  hud.warn(running && shark.biting ? '¡El tiburón muerde la balsa!' : '');
  markers();
  hud.update(dt);
  vm.update(dt, {
    moving: Math.hypot(inp.move.x, inp.move.y) > 0.1, charge, hookOut: hook.out,
    sunDir: world.sky.sunDir, sunColor: world.sky.sunColor, worldCamera: world.camera, underwater: world.submerged, look: inp.look,
  });
  world.render(dt, [world.camera.position, player.pos, shark.pos, hook.out ? hook.pos : player.pos]);
  vm.render(world.renderer);
}

function act(dt, inp) {
  if (inp.taps.has('eat')) { const ok = stats.eat(); if (ok) sound.eat(); hud.toast(ok ? 'Comes algo' : stats.inv.food ? 'No tienes hambre' : 'No tienes comida'); }
  if (inp.taps.has('drink')) { const ok = stats.drink(); if (ok) sound.drink(); hud.toast(ok ? 'Bebes agua' : stats.inv.water ? 'No tienes sed' : 'No tienes agua'); }
  // the spear picked up just to defend goes back on the deck once the shark leaves
  if (autoSpear && !shark.attacking) { tool = 'hook'; vm.set(tool); autoSpear = false; }
  if (inp.taps.has('tool')) { tool = tool === 'hook' ? 'spear' : 'hook'; vm.set(tool); charge = 0; charging = armed = autoSpear = false; sound.ui(); }
  if (inp.taps.has('build') && !player.inWater) { building = !building; sound.ui(); }
  for (const t of inp.taps) if (t.startsWith('pick:')) { pick = t.slice(5); sound.ui(); }
  if (player.inWater) building = false;

  let action = tool === 'hook' ? (hook.out ? 'Recoger' : 'Lanzar') : 'Atacar', icon = tool === 'hook' ? 'hook' : 'spear', hint = '';
  const sharkNear = shark.attacking && shark.head.distanceTo(player.pos) < SPEAR_REACH;
  if (!building) raft.showGhost(null);
  if (building) {
    ({ action, icon, hint } = buildAction(inp));
  } else if (sharkNear) {
    // the shark within reach always gets the big button: one tap strikes it
    action = 'Golpear'; icon = 'spear';
    if (inp.taps.has('action')) { if (tool !== 'spear') { tool = 'spear'; vm.set(tool); autoSpear = true; } stab(true); }
  } else {
    const st = !player.inWater && stations.lookAt(world.camera.position, fwd);
    if (st && st.stored > 0) {
      const def = STATIONS[st.type];
      action = 'Recoger'; icon = def.icon; hint = `${def.verb} (${st.stored})`;
      if (inp.taps.has('action')) { collect([{ loot: stations.collect(st) }], false); }
    } else if (st) {
      hint = `${STATIONS[st.type].name}: ${Math.round(STATIONS[st.type].every - st.t)} s`;
    }
    if (!(st && st.stored > 0)) ({ action, icon, hint } = toolAction(dt, inp, action, icon, hint));
  }
  if (player.inWater && !hint) hint = player.canClimb ? 'Pulsa Subir para volver a la balsa' : 'Nada hasta la balsa';
  hud.interact(hint);
  hud.controls({ tool, action, actionIcon: icon, building, pick, inWater: player.inWater, canClimb: player.canClimb, charge });
}

function toolAction(dt, inp, action, icon, hint) {
  if (tool === 'spear') {
    if (inp.taps.has('action')) stab(false);
    hook.preview(null);
    return { action, icon, hint };
  }
  if (hook.out) { hook.preview(null); return { action: 'Recoger', icon: 'hook', hint: hint || 'Mantén Recoger para traer el gancho' }; }
  if (inp.taps.has('action')) armed = true;   // a throw needs a fresh press
  const near = !charging && debris.nearest(player.pos, 3, fwd, 0.55);
  if (near) {
    hook.preview(null);
    if (inp.taps.has('action')) { debris.take(near); tally.picked++; collect([near]); armed = false; }
    return { action: 'Coger', icon: 'hand', hint };
  }
  if (armed && inp.held.has('action')) {
    charging = true;
    charge = Math.min(1, charge + dt / 0.9);
    hook.preview(hand, fwd, charge, world.waterAt(1), debris, player.pos);
    return { action, icon, hint: 'Suelta para lanzar' };
  }
  hook.preview(null);
  if (charging) { hook.throw(hand, fwd, charge); charging = armed = false; charge = 0; }
  return { action, icon, hint: hint || (player.inWater || goal > 1 ? '' : 'Mantén Lanzar y apunta con el arco') };
}

function buildAction(inp) {
  const tap = inp.taps.has('action');
  if (pick === 'tile') {
    const slot = buildSlot();
    if (!slot) { raft.showGhost(null); return { action: 'Colocar', icon: 'tile', hint: 'Mira al agua junto al borde' }; }
    const ok = stats.has(COST);
    raft.showGhost(slot[0], slot[1], ok);
    if (ok && tap) {
      stats.spend(COST);
      raft.place(slot[0], slot[1]);
      // it drops into the water: a splash round it and the whole raft dips
      raft.toWorld(raft.cellCenter(slot[0], slot[1], _a), _a);
      fx.splash(_a.setY(world.waterAt(1)), 0.9);
      raft.applyForce(_a, _f.set(0, -5000, 0), 0.05);
      sound.build();
      sound.splash(0.5);
      hud.toast('Casilla añadida');
    }
    return { action: 'Colocar', icon: 'tile', hint: ok ? 'Casilla nueva aquí' : 'Necesitas 2 de madera y 1 de plástico' };
  }
  const cell = lookCell();
  if (pick === 'repair') {
    raft.showGhost(cell ? cell[0] : null, cell?.[1], true);
    if (!cell) return { action: 'Reparar', icon: 'repair', hint: 'Mira una casilla de la balsa' };
    const t = cell[2], ok = t.hp < TILE_HP && stats.has(REPAIR_COST);
    if (ok && tap) { stats.spend(REPAIR_COST); raft.repair(t); sound.build(); hud.toast('Casilla reparada'); }
    return { action: 'Reparar', icon: 'repair', hint: t.hp >= TILE_HP ? 'Esta casilla está entera' : `Estado ${Math.round(t.hp)}% · 1 de madera` };
  }
  const def = STATIONS[pick];
  if (!cell) { raft.showGhost(null); return { action: 'Colocar', icon: pick, hint: 'Mira una casilla libre de la balsa' }; }
  const fits = stations.canPlace(pick, cell[0], cell[1]), ok = fits && stats.has(def.cost);
  raft.showGhost(cell[0], cell[1], ok);
  if (ok && tap) { stats.spend(def.cost); stations.add(pick, cell[0], cell[1]); sound.build(); hud.toast(`${def.name} construido`); }
  const why = !fits ? (def.edge ? 'El sedal va en una casilla del borde, libre' : 'Esa casilla ya está ocupada') : !ok ? 'Te faltan materiales' : def.name;
  return { action: 'Colocar', icon: pick, hint: why };
}

function stab(auto) {
  vm.thrust();
  tmp.subVectors(shark.head, player.pos);   // its head is what comes at you
  if (tmp.length() < SPEAR_REACH && (auto || tmp.normalize().dot(fwd) > 0.5)) {
    shark.hit();
    sound.hit();
    fx.splash(shark.head.clone().setY(world.waterAt(2)), 0.7);
    tally.repelled++;
    hud.toast(shark.state === 'flee' ? '¡El tiburón huye!' : '¡Le has dado! Se aparta');
  } else sound.whoosh();
}

// the deck point under the crosshair (raft frame), or null
function deckHit() {
  raft.toLocal(world.camera.position, _o);
  _dl.copy(fwd).applyQuaternion(_q.copy(raft.body.quat).invert());
  if (_dl.y > -0.05) return null;
  const t = (THICK / 2 - _o.y) / _dl.y;
  return t < 0 || t > 8 ? null : [_o.x + _dl.x * t, _o.z + _dl.z * t, _dl];
}

function lookCell() {
  const h = deckHit();
  if (!h) return null;
  const tile = raft.tileAt(h[0], h[1]);
  return tile ? [tile.i, tile.j, tile] : null;
}

// the empty cell next to the raft that the player is looking at, if any
function buildSlot() {
  const h = deckHit();
  if (!h) return null;
  let [x, z] = h;
  const d = h[2], l = Math.hypot(d.x, d.z) || 1, sx = (d.x / l) * 0.25, sz = (d.z / l) * 0.25;
  for (let k = 0; k < 14; k++) {   // over the deck: carry on along the look to the first free cell
    const [i, j] = raft.cellOf(x, z);
    if (!raft.tileAt(x, z)) return raft.canPlace(i, j) ? [i, j] : null;
    x += sx;
    z += sz;
  }
  return null;
}

function collect(items, discard = true) {
  const got = {};
  for (const it of items) {
    for (const k in it.loot) got[k] = (got[k] ?? 0) + it.loot[k];
    if (discard && it.body) {   // out of the water and up to your hands
      world.floaters.remove(it.body);
      world.scene.add(it.body.object);
      pickups.push({ o: it.body.object, from: it.body.pos.clone(), t: 0 });
      fx.splash(it.body.pos, 0.25);
    }
  }
  stats.add(got);
  sound.pickup();
  hud.toast(Object.entries(got).filter(([, n]) => n > 0).map(([k, n]) => `+${n} ${NAMES[k]}`).join('   '));
}

function biteRaft(tile, amount, chomp) {
  raft.toWorld(raft.cellCenter(tile.i, tile.j, _a).setY(0.1), _a);
  if (chomp) {
    fx.chips(_a);
    fx.splash(_dk.copy(shark.head).setY(world.waterAt(2)), 0.5);
    sound.bite();
    raft.applyForce(_a, _f.set(0, -4000, 0), 0.05);
  }
  const broke = raft.damage(tile, amount);
  if (broke) {   // what is left of it floats away as loose boards
    for (let k = 0; k < 2; k++) {
      debris.spawnPlank(_dk.set(_a.x + (Math.random() - 0.5) * 0.8, _a.y + 0.1, _a.z + (Math.random() - 0.5) * 0.8), _f.set((Math.random() - 0.5) * 2, 1.2, (Math.random() - 0.5) * 2));
    }
    fx.chips(_a);
    fx.splash(_a, 1.2);
    hud.toast('¡El tiburón ha arrancado una casilla!');
    sound.crack();
  }
  return broke;
}

// You have a shadow: a rough body that only the shadow pass draws (nothing of it is ever
// seen directly), standing where the player stands.
function shadowBody() {
  const g = new THREE.Group(), m = new THREE.MeshBasicMaterial();
  const part = (geo, x, y, rz = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, 0);
    o.rotation.z = rz;
    o.layers.set(SHADOW_ONLY_LAYER);
    g.add(o);
  };
  part(new THREE.SphereGeometry(0.105, 10, 8), 0, 1.63);
  part(new THREE.CapsuleGeometry(0.15, 0.36, 4, 10), 0, 1.2);
  part(new THREE.CapsuleGeometry(0.13, 0.12, 4, 10), 0, 0.92);
  for (const s of [-1, 1]) {
    part(new THREE.CapsuleGeometry(0.075, 0.68, 4, 8), s * 0.1, 0.42);
    part(new THREE.CapsuleGeometry(0.05, 0.5, 4, 8), s * 0.25, 1.14, s * 0.12);
  }
  return g;
}

// height of the deck under a world point, or far below when it is over open water
function deckAt(p) {
  raft.toLocal(p, _dk);
  if (!raft.tileAt(_dk.x, _dk.z)) return -1e9;
  return raft.toWorld(_dk.setY(THICK / 2), _dk).y;
}

// collected pieces fly from where they floated up to the player, shrinking into the hands
function liftPickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i];
    k.t += dt / 0.34;
    if (k.t >= 1) { k.o.removeFromParent(); pickups.splice(i, 1); continue; }
    const e = k.t * k.t * (3 - 2 * k.t);
    _dk.copy(world.camera.position).addScaledVector(fwd, 0.3);
    _dk.y -= 0.5;
    k.o.position.lerpVectors(k.from, _dk, e);
    k.o.position.y += Math.sin(Math.PI * e) * 0.35;
    k.o.scale.setScalar(1 - 0.7 * e * e);
    k.o.rotation.y += dt * 4;
  }
}

function bitePlayer(amount) {
  stats.damage(amount, 'el tiburón');
  hud.hurt();
  sound.hurt();
  fx.splash(player.pos, 0.8);
  hud.toast('¡Te ha mordido el tiburón!');
}

function goals() {
  while (goal < GOALS.length && GOALS[goal].done()) {
    goal++;
    sound.pickup();
    hud.toast(goal < GOALS.length ? '¡Objetivo cumplido!' : '¡Ya sabes lo básico! Ahora, a sobrevivir');
  }
  hud.objective(goal < GOALS.length ? GOALS[goal].text : `Sobreviviendo <b>${fmt(survived)}</b>`);
}

// on-screen markers: the health of the tile being bitten, and an arrow on the edge of the
// screen towards the shark whenever it's coming and out of view
function markers() {
  if (running && shark.biting) {
    const t = shark.target.tile;
    raft.toWorld(raft.cellCenter(t.i, t.j, _a).setY(0.6), _a).project(world.camera);
    if (_a.z < 1 && Math.abs(_a.x) < 1 && Math.abs(_a.y) < 1) hud.tileHp((_a.x + 1) / 2 * innerWidth, (1 - _a.y) / 2 * innerHeight, t.hp / TILE_HP);
    else hud.tileHp(null);
  } else hud.tileHp(null);
  if (!running || !shark.attacking) { hud.arrow(null); return; }
  _a.copy(shark.pos).project(world.camera);
  const behind = _a.z > 1;
  if (!behind && Math.abs(_a.x) < 0.85 && Math.abs(_a.y) < 0.8) { hud.arrow(null); return; }
  let sx = behind ? -_a.x : _a.x, sy = behind ? _a.y : -_a.y;
  const l = Math.hypot(sx, sy) || 1;
  sx /= l; sy /= l;
  hud.arrow(innerWidth / 2 + sx * (innerWidth / 2 - 46), innerHeight / 2 + sy * (innerHeight / 2 - 46), Math.atan2(sx, -sy));
}

// models and textures first (with progress on the button), then the heavy ocean bake
setTimeout(async () => {
  let failed = false;
  try {
    await loadAssets((f) => { if (!failed) { $('play').textContent = `Cargando… ${Math.round(f * 100)} %`; $('loadFill').style.width = `${Math.round(f * 85)}%`; } });
    $('play').textContent = 'Preparando el océano…';
    await new Promise((r) => setTimeout(r, 30));   // let the text paint
    boot();
  } catch (e) {
    failed = true;
    console.error(e);
    $('play').textContent = `Error: ${e?.message ?? 'no se pudieron cargar los recursos'}`;
  }
}, 60);
