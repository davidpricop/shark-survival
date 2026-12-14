// Thin layer over the HUD elements in index.html; only touches the DOM when a value changes.
const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.cache = new Map();
    this.toastT = 0;
    this.bars = { health: $('barHealth'), food: $('barFood'), water: $('barWater'), air: $('barAir') };
  }

  set(id, prop, value) {
    const k = id + prop;
    if (this.cache.get(k) === value) return;
    this.cache.set(k, value);
    const el = $(id);
    if (prop === 'text') el.textContent = value;
    else if (prop === 'hidden') el.hidden = value;
    else if (prop === 'width') el.style.width = value;
    else if (prop === 'class') el.className = value;
  }

  stats(s, inWater) {
    for (const [k, el] of Object.entries(this.bars)) this.set(el.id, 'width', `${Math.round(s[k])}%`);
    this.set('rowAir', 'hidden', !inWater && s.air >= 100);
    this.set('rowHealth', 'class', s.health < 30 ? 'row low' : 'row');
    this.set('invWood', 'text', String(s.inv.wood));
    this.set('invPlastic', 'text', String(s.inv.plastic));
    this.set('invFood', 'text', String(s.inv.food));
    this.set('invWater', 'text', String(s.inv.water));
  }

  controls({ tool, building, inWater, canClimb, action, charge }) {
    this.set('btnAction', 'text', action);
    this.set('btnTool', 'text', tool === 'hook' ? 'Lanza' : 'Gancho');
    this.set('btnBuild', 'class', building ? 'btn small on' : 'btn small');
    this.set('btnJump', 'hidden', inWater);
    this.set('btnBuild', 'hidden', inWater);
    this.set('btnDive', 'hidden', !inWater);
    this.set('btnClimb', 'hidden', !canClimb);
    this.set('charge', 'hidden', charge <= 0);
    this.set('chargeFill', 'width', `${Math.round(charge * 100)}%`);
  }

  hint(text) {
    this.set('hint', 'text', text);
    this.set('hint', 'hidden', !text);
  }

  warn(text) {
    this.set('warn', 'text', text);
    this.set('warn', 'hidden', !text);
  }

  toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    this.toastT = 2.2;
  }

  fps(v) { this.set('fps', 'text', `${v} FPS`); }

  over(cause) {
    $('overCause').textContent = `Causa: ${cause}.`;
    $('over').hidden = false;
  }

  update(dt) {
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) $('toast').hidden = true;
  }
}
