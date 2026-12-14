// Thin layer over the HUD elements in index.html; only touches the DOM when a value changes.
const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.cache = new Map();
    this.toastT = 0;
    this.hurtT = 0;
  }

  set(id, prop, value) {
    const k = id + '|' + prop;
    if (this.cache.get(k) === value) return;
    this.cache.set(k, value);
    const el = $(id);
    if (prop === 'text') el.textContent = value;
    else if (prop === 'html') el.innerHTML = value;
    else if (prop === 'hidden') el.hidden = value;
    else if (prop === 'width') el.style.width = value;
    else if (prop === 'class') el.className = value;
    else if (prop === 'href') el.setAttribute('href', value);
    else if (prop === 'transform') el.style.transform = value;
    else if (prop === 'opacity') el.style.opacity = value;
  }

  stats(s, inWater) {
    const bar = (id, v) => this.set(id, 'width', `${Math.round(v)}%`);
    bar('barHealth', s.health); bar('barFood', s.food); bar('barWater', s.water); bar('barAir', s.air);
    this.set('rowAir', 'hidden', !inWater && s.air >= 100);
    this.set('rowHealth', 'class', s.health < 30 ? 'row low' : 'row');
    this.set('rowFood', 'class', s.food < 20 ? 'row low' : 'row');
    this.set('rowWater', 'class', s.water < 20 ? 'row low' : 'row');
    this.set('rowAir', 'class', s.air < 30 ? 'row low' : 'row');
    this.set('invWood', 'text', String(s.inv.wood));
    this.set('invPlastic', 'text', String(s.inv.plastic));
    this.set('invFood', 'text', String(s.inv.food));
    this.set('invWater', 'text', String(s.inv.water));
  }

  controls({ tool, action, actionIcon, building, pick, inWater, canClimb, charge }) {
    this.set('actLabel', 'text', action);
    this.set('actIcon', 'href', `#i-${actionIcon}`);
    this.set('toolIcon', 'href', tool === 'hook' ? '#i-spear' : '#i-hook');
    this.set('toolLabel', 'text', tool === 'hook' ? 'Lanza' : 'Gancho');
    this.set('btnBuild', 'class', building ? 'btn small on' : 'btn small');
    this.set('btnJump', 'hidden', inWater);
    this.set('btnBuild', 'hidden', inWater);
    this.set('btnTool', 'hidden', building);
    this.set('btnDive', 'hidden', !inWater);
    this.set('btnClimb', 'hidden', !canClimb);
    this.set('palette', 'hidden', !building);
    for (const el of document.querySelectorAll('.pick')) {
      const on = el.dataset.tap === `pick:${pick}`;
      if (el.classList.contains('on') !== on) el.classList.toggle('on', on);
    }
    this.set('charge', 'hidden', charge <= 0);
    this.set('chargeFill', 'width', `${Math.round(charge * 100)}%`);
  }

  objective(html) {
    this.set('objective', 'html', html);
    this.set('objective', 'hidden', !html);
  }

  interact(text) {
    this.set('interact', 'text', text);
    this.set('interact', 'hidden', !text);
  }

  hint(text) { this.interact(text); }

  warn(text) {
    this.set('warn', 'text', text);
    this.set('warn', 'hidden', !text);
  }

  // shark marker on the screen edge: x, y in px and the angle it points along (rad)
  arrow(x, y, angle) {
    if (x === null) { this.set('arrow', 'hidden', true); return; }
    this.set('arrow', 'hidden', false);
    this.set('arrow', 'transform', `translate(${Math.round(x) - 13}px, ${Math.round(y) - 13}px) rotate(${angle.toFixed(2)}rad)`);
  }

  tileHp(x, y, frac) {
    if (x === null) { this.set('tileHp', 'hidden', true); return; }
    this.set('tileHp', 'hidden', false);
    this.set('tileHp', 'transform', `translate(${Math.round(x)}px, ${Math.round(y)}px)`);
    this.set('tileHpFill', 'width', `${Math.round(frac * 100)}%`);
  }

  hurt() { this.hurtT = 0.5; }

  toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.hidden = false;
    this.toastT = 2.2;
  }

  fps(v) { this.set('fps', 'text', `${v} FPS`); }

  over(cause, time) {
    $('overCause').textContent = `Causa: ${cause}. Has sobrevivido ${time}.`;
    $('over').hidden = false;
  }

  update(dt) {
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) $('toast').hidden = true;
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.set('vignette', 'opacity', (this.hurtT * 2).toFixed(2));
  }
}
