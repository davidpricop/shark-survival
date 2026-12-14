// Touch: left part of the screen = floating joystick, right part = drag to look.
// On-screen buttons carry data-hold (held while pressed, also a tap on press) or data-tap.
// Desktop (for testing): WASD, mouse look with pointer lock, left click = action,
// Space jump, C dive, Q tool, B build, E climb, F eat, G drink.
const JOY_R = 56;          // joystick travel (px)
const MOUSE_SCALE = 0.45;  // mouse counts -> touch-pixel equivalents

const KEY_TAPS = { KeyQ: 'tool', KeyB: 'build', KeyE: 'climb', KeyF: 'eat', KeyG: 'drink', Space: 'jump' };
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

    for (const el of document.querySelectorAll('[data-hold]')) {
      const name = el.dataset.hold;
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation(); e.preventDefault();
        el.setPointerCapture?.(e.pointerId);
        this.held.add(name); this.taps.add(name); el.classList.add('on');
      });
      const off = () => { this.held.delete(name); el.classList.remove('on'); };
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, off);
    }
    for (const el of document.querySelectorAll('[data-tap]')) {
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.taps.add(el.dataset.tap); });
    }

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
