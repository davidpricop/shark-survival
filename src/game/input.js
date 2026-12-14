// Touch: left part of the screen = floating joystick, right part = drag to look.
// On-screen buttons carry data-hold (held while pressed, also a tap on press) or data-tap.
// Desktop: WASD, mouse look with pointer lock, left click = action (hold to charge or reel),
// Space jump, C dive, Q or the wheel tool, B build, 1-4 what to build, E climb, F eat, G drink.
const JOY_R = 56;          // joystick travel (px)
const MOUSE_SCALE = 0.45;  // mouse counts -> touch-pixel equivalents
const DRAG_DEAD = 6;       // px a finger on a button must slide before it turns the camera

const KEY_TAPS = {
  KeyQ: 'tool', KeyB: 'build', KeyE: 'climb', KeyF: 'eat', KeyG: 'drink', Space: 'jump',
  Digit1: 'pick:tile', Digit2: 'pick:still', Digit3: 'pick:rod', Digit4: 'pick:repair',
};
const KEY_HOLDS = { Space: 'jump', KeyC: 'dive' };

export class Input {
  constructor(surface, joyBase, joyKnob) {
    this.surface = surface;
    this.joyBase = joyBase;
    this.joyKnob = joyKnob;
    this.move = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };
    this.held = new Set();
    this.taps = new Set();
    this.keys = new Set();
    this.joy = null;
    this.lookPtr = null;
    this.enabled = false;

    surface.addEventListener('pointerdown', (e) => this.down(e));
    surface.addEventListener('pointermove', (e) => this.moveEv(e));
    for (const t of ['pointerup', 'pointercancel']) surface.addEventListener(t, (e) => this.up(e));

    // A finger that presses a button and then slides also turns the camera, so the
    // right thumb never loses the view (aim while charging the hook, look while diving...).
    this.drag = new Map();
    const grab = (el, e) => {
      e.stopPropagation(); e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      if (e.pointerType !== 'mouse') this.drag.set(e.pointerId, { x: e.clientX, y: e.clientY, live: false });
    };
    const steer = (e) => {
      const d = this.drag.get(e.pointerId);
      if (!d) return;
      // small dead zone so a plain tap never nudges the view
      if (!d.live && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_DEAD) return;
      d.live = true;
      this.look.x += e.clientX - d.x;
      this.look.y += e.clientY - d.y;
      d.x = e.clientX; d.y = e.clientY;
    };
    const release = (e) => this.drag.delete(e.pointerId);
    for (const el of document.querySelectorAll('[data-hold]')) {
      const name = el.dataset.hold;
      el.addEventListener('pointerdown', (e) => { grab(el, e); this.held.add(name); this.taps.add(name); el.classList.add('on'); });
      el.addEventListener('pointermove', steer);
      const off = (e) => { release(e); this.held.delete(name); el.classList.remove('on'); };
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, off);
    }
    for (const el of document.querySelectorAll('[data-tap]')) {
      el.addEventListener('pointerdown', (e) => { grab(el, e); this.taps.add(el.dataset.tap); });
      el.addEventListener('pointermove', steer);
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, release);
    }

    // iOS Safari ignores user-scalable=no: block pinch and double-tap zoom here as well.
    const block = (e) => { if (e.cancelable) e.preventDefault(); };
    for (const t of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(t, block, { passive: false });
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) block(e); }, { passive: false });
    let lastEnd = -1e9;
    document.addEventListener('touchend', (e) => {
      if (e.timeStamp - lastEnd < 320) block(e);
      lastEnd = e.timeStamp;
    }, { passive: false });

    addEventListener('keydown', (e) => {
      if (!this.enabled || e.repeat) return;
      this.keys.add(e.code);
      if (KEY_TAPS[e.code]) this.taps.add(KEY_TAPS[e.code]);
      if (KEY_HOLDS[e.code]) this.held.add(KEY_HOLDS[e.code]);
      if (e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (KEY_HOLDS[e.code]) this.held.delete(KEY_HOLDS[e.code]);
    });
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== surface) return;
      this.look.x += e.movementX * MOUSE_SCALE;
      this.look.y += e.movementY * MOUSE_SCALE;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.held.delete('action'); });
    addEventListener('wheel', () => { if (this.enabled && document.pointerLockElement === surface) this.taps.add('tool'); }, { passive: true });
    addEventListener('blur', () => { this.keys.clear(); this.held.clear(); });
  }

  down(e) {
    if (!this.enabled) return;
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      if (document.pointerLockElement !== this.surface) {
        try { this.surface.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not allowed here */ }
        return;
      }
      this.held.add('action'); this.taps.add('action');
      return;
    }
    e.preventDefault();
    this.surface.setPointerCapture?.(e.pointerId);
    if (!this.joy && e.clientX < innerWidth * 0.45) {
      this.joy = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.joyBase.style.transform = `translate(${e.clientX - JOY_R}px, ${e.clientY - JOY_R}px)`;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.joyBase.hidden = false;
    } else if (!this.lookPtr) {
      this.lookPtr = { id: e.pointerId, x: e.clientX, y: e.clientY };
    }
  }

  moveEv(e) {
    if (this.joy && e.pointerId === this.joy.id) {
      let dx = e.clientX - this.joy.x, dy = e.clientY - this.joy.y;
      const l = Math.hypot(dx, dy);
      if (l > JOY_R) { dx *= JOY_R / l; dy *= JOY_R / l; }
      this.move.x = dx / JOY_R;
      this.move.y = -dy / JOY_R;
      this.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (this.lookPtr && e.pointerId === this.lookPtr.id) {
      this.look.x += e.clientX - this.lookPtr.x;
      this.look.y += e.clientY - this.lookPtr.y;
      this.lookPtr.x = e.clientX;
      this.lookPtr.y = e.clientY;
    }
  }

  up(e) {
    if (this.joy && e.pointerId === this.joy.id) {
      this.joy = null;
      this.move.x = this.move.y = 0;
      this.joyBase.hidden = true;
    }
    if (this.lookPtr && e.pointerId === this.lookPtr.id) this.lookPtr = null;
  }

  // one frame of input; look deltas and taps are consumed
  read() {
    let mx = this.move.x, my = this.move.y;
    if (!this.joy) {
      const k = this.keys;
      mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const l = Math.hypot(mx, my);
      if (l > 1) { mx /= l; my /= l; }
    }
    const out = { move: { x: mx, y: my }, look: { x: this.look.x, y: this.look.y }, held: new Set(this.held), taps: this.taps };
    this.look.x = this.look.y = 0;
    this.taps = new Set();
    if (!this.enabled) { out.move.x = out.move.y = 0; out.look.x = out.look.y = 0; out.held.clear(); out.taps.clear(); }
    return out;
  }
}
