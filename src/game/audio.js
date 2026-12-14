// Every sound is synthesised with Web Audio, no files: a breathing ocean bed, water lapping
// at the raft, splashes, the hook, pickups, hammering, bites and a low drone while the
// shark is on the attack. Under water everything goes through a low-pass filter.
export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.lapT = 1;
  }

  // must run inside a user gesture (iOS)
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.out = ctx.createGain();
    this.out.gain.value = this.enabled ? 0.9 : 0;
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 18000;
    this.out.connect(this.muffle).connect(ctx.destination);
    this.white = this.noiseBuffer(2, false);

    // ocean bed: looping brown noise, slowly swelling
    const bed = ctx.createBufferSource();
    bed.buffer = this.noiseBuffer(6, true);
    bed.loop = true;
    const lp = this.filter('lowpass', 520, 0.5);
    const g = ctx.createGain();
    g.gain.value = 0.32;
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 0.09;
    depth.gain.value = 0.12;
    lfo.connect(depth).connect(g.gain);
    bed.connect(lp).connect(g).connect(this.out);
    bed.start();
    lfo.start();

    // tension drone: two detuned saws, faded in by setTension()
    this.drone = ctx.createGain();
    this.drone.gain.value = 0;
    const dlp = this.filter('lowpass', 240, 1);
    for (const f of [55, 55.7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(dlp);
      o.start();
    }
    dlp.connect(this.drone).connect(this.out);
  }

  noiseBuffer(seconds, brown) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }

  filter(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05);
  }

  setUnderwater(u) {
    if (this.ctx) this.muffle.frequency.setTargetAtTime(u ? 650 : 18000, this.ctx.currentTime, 0.08);
  }

  setTension(level) {
    if (this.ctx) this.drone.gain.setTargetAtTime(0.09 * level, this.ctx.currentTime, 0.6);
  }

  // a burst of filtered noise with a fast attack and an exponential tail
  burst({ type = 'bandpass', freq = 1000, to = null, q = 1, gain = 0.4, decay = 0.25, delay = 0 }) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    const t = ctx.currentTime + delay, src = ctx.createBufferSource(), f = this.filter(type, freq, q), g = ctx.createGain();
    src.buffer = this.white;
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + decay);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 1.5, decay + 0.05);
  }

  tone({ type = 'sine', freq = 440, to = null, gain = 0.25, decay = 0.2, delay = 0 }) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled) return;
    const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + decay);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  splash(size = 1) { this.burst({ freq: 1400, to: 500, q: 0.7, gain: 0.25 + 0.25 * size, decay: 0.25 + 0.35 * size }); }
  whoosh() { this.burst({ freq: 500, to: 2200, q: 1.5, gain: 0.25, decay: 0.3 }); }
  reel() { this.tone({ type: 'square', freq: 1700, gain: 0.03, decay: 0.03 }); }
  pickup() { this.tone({ freq: 660, gain: 0.18, decay: 0.12 }); this.tone({ freq: 990, gain: 0.16, decay: 0.18, delay: 0.08 }); }
  build() { for (let k = 0; k < 3; k++) { this.tone({ freq: 190, to: 120, gain: 0.35, decay: 0.12, delay: k * 0.14 }); this.burst({ freq: 2500, gain: 0.12, decay: 0.05, delay: k * 0.14 }); } }
  ui() { this.tone({ freq: 880, gain: 0.06, decay: 0.05 }); }
  eat() { this.burst({ type: 'lowpass', freq: 900, gain: 0.25, decay: 0.12 }); this.burst({ type: 'lowpass', freq: 800, gain: 0.2, decay: 0.12, delay: 0.18 }); }
  drink() { for (let k = 0; k < 3; k++) this.tone({ freq: 300 + k * 60, to: 520 + k * 60, gain: 0.08, decay: 0.09, delay: k * 0.15 }); }
  bite() { this.burst({ type: 'lowpass', freq: 1100, gain: 0.5, decay: 0.22 }); this.tone({ freq: 90, to: 45, gain: 0.45, decay: 0.3 }); }
  crack() { this.burst({ freq: 2600, to: 700, q: 0.8, gain: 0.45, decay: 0.35 }); this.tone({ type: 'triangle', freq: 140, to: 60, gain: 0.3, decay: 0.4 }); }
  hit() { this.tone({ freq: 160, to: 70, gain: 0.45, decay: 0.18 }); this.burst({ type: 'lowpass', freq: 600, gain: 0.3, decay: 0.15 }); }
  hurt() { this.tone({ type: 'triangle', freq: 120, to: 50, gain: 0.5, decay: 0.35 }); }

  // water lapping at the raft every couple of seconds while standing on it
  update(dt, onRaft) {
    if (!this.ctx || !onRaft) return;
    if ((this.lapT -= dt) <= 0) {
      this.lapT = 1.2 + Math.random() * 2.2;
      this.burst({ freq: 700 + Math.random() * 500, to: 300, q: 0.8, gain: 0.07 + Math.random() * 0.06, decay: 0.35 + Math.random() * 0.3 });
    }
  }
}
