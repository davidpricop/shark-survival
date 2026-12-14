// Health, hunger, thirst and breath, plus the inventory.
const HUNGER_S = 480, THIRST_S = 360;   // seconds from full to empty

export class Survival {
  constructor() {
    this.health = 100;
    this.food = 100;
    this.water = 100;
    this.air = 100;
    this.inv = { wood: 2, plastic: 1, food: 1, water: 1 };   // enough for a first foundation
    this.dead = false;
    this.cause = '';
  }

  add(loot) { for (const k in loot) this.inv[k] = (this.inv[k] ?? 0) + loot[k]; }
  has(cost) { return Object.entries(cost).every(([k, n]) => (this.inv[k] ?? 0) >= n); }
  spend(cost) { for (const k in cost) this.inv[k] -= cost[k]; }

  eat() {
    if (this.inv.food <= 0 || this.food > 95) return false;
    this.inv.food--;
    this.food = Math.min(100, this.food + 40);
    return true;
  }

  drink() {
    if (this.inv.water <= 0 || this.water > 95) return false;
    this.inv.water--;
    this.water = Math.min(100, this.water + 45);
    return true;
  }

  damage(n, cause) {
    if (this.dead) return;
    this.health -= n;
    if (this.health <= 0) { this.health = 0; this.dead = true; this.cause = cause; }
  }

  update(dt, headUnder) {
    if (this.dead) return;
    this.food = Math.max(0, this.food - (dt * 100) / HUNGER_S);
    this.water = Math.max(0, this.water - (dt * 100) / THIRST_S);
    this.air = headUnder ? Math.max(0, this.air - dt * 12) : Math.min(100, this.air + dt * 40);
    if (this.food <= 0) this.damage(dt, 'el hambre');
    if (this.water <= 0) this.damage(dt * 1.2, 'la sed');
    if (this.air <= 0) this.damage(dt * 10, 'ahogamiento');
    if (this.food > 50 && this.water > 50 && this.air > 0) this.health = Math.min(100, this.health + dt * 0.5);
  }
}
