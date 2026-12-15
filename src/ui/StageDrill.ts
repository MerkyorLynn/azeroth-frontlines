import type { Actor, CombatSim } from '../engine/CombatSim';
import { SKILLS, lineSkills } from '../data/skills';
import { UNITS, isPost } from '../data/units';

// Only the in-memory stage uses these marks and clocks. Damage, spell eligibility,
// secondary targets and delayed reactions all go through the regular simulation.
const CONTACT = .47;
const RELEASE = 1.52;
const Z = 3.45;

export class StageDrill {
  readonly guard: number;
  readonly support: number;
  readonly ally: number;
  readonly line: boolean;
  private hero?: Actor;
  private casualty?: Actor;
  private archer?: Actor;
  private reinforcements = false;
  private impact = Infinity;
  private fast = false;

  constructor(private sim: CombatSim, private id: number,
    private reaction: (kind: string) => void) {
    const blue = sim.factions[0] === 'alliance';
    this.guard = blue ? 103 : 204;
    this.support = id === 252 ? 135 : id === 145 ? (blue ? 122 : 247) : blue ? 104 : 206;
    this.ally = blue ? 201 : 101;
    this.line = lineSkills.includes(id) || id === 250 || id === 152 || id === 251;
    sim.queues[0].splice(0, 8, id, this.ally);
    sim.queues[1].splice(0, 8, this.guard, this.support);
  }

  private dummy(x: number, z: number, unit = this.guard) {
    const a = this.sim.spawn(1, unit, x, z)!;
    a.hp = a.maxHp = 6000;
    a.age = 1;
    a.speed = 0;
    a.cd = a.dashCD = a.stepCD = 30;
    return a;
  }

  private friend(x: number, z: number, fraction: number) {
    const a = this.sim.spawn(0, this.ally, x, z)!;
    a.hp *= fraction;
    a.age = 1;
    a.speed = 0;
    a.cd = 30;
    return a;
  }

  private ranks() {
    const id = this.id;
    const x = this.hero!.x;
    if (this.line) {
      // The single front target takes the comparison hit before the column
      // forms. Even the ordinary shot of the glaive cart can pierce.
      const length = Math.min(3.55 - x, id === 152 || id === 251
        ? this.hero!.range + .65 : Math.max(5, this.hero!.range + 1) - .14);
      const front = this.sim.units.find(a => a.side === 1)!;
      const step = (length - (front.x - x)) / 3;
      for (let k = 1; k <= 3; k++) {
        // Offset the health bars without leaving the narrowest line hitbox.
        const z = Z + (k === 1 ? -.24 : k === 2 ? .24 : -.18);
        const target = this.dummy(front.x + k * step, z, k === 3 && id !== 145 ? this.support : this.guard);
        if (id === 152 && k === 3) this.archer = target;
      }
    } else {
      const chain = SKILLS[id].action === 'chain';
      this.dummy(1.32, Z - 1.18);
      this.dummy(chain ? 2.12 : 1.4, Z + 1.18);
      const rear = this.dummy(id === 252 ? 1.97 : chain ? 3.18 : 2.8, Z - (chain ? .23 : 0), this.support);
      if (id === 151 || id === 253) this.archer = rear;
    }
    this.reinforcements = true;
  }

  begin(instant = false) {
    const { sim, id } = this;
    this.fast = instant;
    this.impact = Infinity;
    this.hero = this.casualty = this.archer = undefined;
    this.reinforcements = false;
    sim.resetStageMagic();
    sim.units.length = 0;
    sim.elapsed = 0;
    for (const t of sim.towers) {
      t.hp = t.maxHp;
      t.burn = undefined;
      t.shred = 0;
      t.cd = 1000;
    }
    if (isPost(id)) {
      // A post has no normal attack. Show a soldier's attack, then the
      // actual on-placement pulse and its effect on that same soldier.
      for (const z of [2.46, 4.36]) {
        this.dummy(.84, z);
        const ally = this.friend(-.17, z, .65);
        if (z < Z && !instant) ally.cd = CONTACT;
        if (id === 254) ally.silence = ally.slowTime = 4;
      }
      if (instant) this.hero = sim.spawn(0, id, -1.7, Z);
      return;
    }
    const u = UNITS[id], tower = sim.towers[4];
    const gap = Math.min(u.attackRange - .07, this.line ? 2.32 : 3.07);
    const tx = this.line ? -.48 : .5;
    const hero = this.hero = u.buildingOnly
      ? sim.spawn(0, id, tower.x, tower.z + Math.min(4.12, gap + .34))!
      : sim.spawn(0, id, tx - gap, Z)!;
    hero.opener = instant ? 0 : 1;
    hero.skillCD = 0;
    hero.cd = instant ? 0 : CONTACT;
    hero.stepCD = hero.dashCD = 10;
    if (instant) hero.age = .36;
    if (!instant) {
      // A short run into the original attack radius. Never extend the range.
      const approach = hero.speed * .28;
      if (u.buildingOnly) hero.z += approach;
      else hero.x -= approach;
    }
    for (const pet of sim.units) if (pet.summonName) {
      pet.x = hero.x - (pet.unit?.id === 104 ? .75 : -.33);
      pet.z = pet.unit?.id === 104 ? Z + 1.95 : pet.z < Z ? Z - 1.56 : Z + 1.35;
      pet.cd = 2.55;
    }
    if (u.buildingOnly) return;
    if (SKILLS[id].selfHealPct || [144,145,243,153].includes(id)) hero.hp *= .62;
    if (SKILLS[id].action === 'heal_wave') {
      hero.hp *= .58;
      hero.healCD = 2.7;
      for (const dz of [-1.2,1.25]) this.friend(hero.x + .82, Z + dz, .36);
    }
    if (id === 253) this.casualty = this.friend(-.4, Z + 1.26, .27);
    if (id === 152) this.casualty = hero;
    if (id === 153 || id === 251) this.friend(-.24, Z + 1.14, .4);
    // Keep the airborne priority target in melee reach during the wind-up.
    this.dummy(tx, Z, id === 145 ? this.support : this.guard);
    if (!this.line || instant) this.ranks();
    if (instant && id === 253) this.strikeCasualty();
  }

  private strikeCasualty() {
    const a = this.casualty!, enemy = this.archer!;
    this.sim.damage(enemy, a, (a.maxHp + a.shield) * 2);
    if (a.egg) this.reaction('egg');
    if (a.guardUntil > this.sim.elapsed) this.reaction('guard');
    this.casualty = this.archer = undefined;
  }

  step(dt: number) {
    const { sim, id, hero } = this;
    const time = sim.elapsed;
    if (isPost(id)) {
      if (!hero) {
        for (const a of sim.units) if (a.side === 0 && a.strikes) a.cd = 30;
      }
      if (!hero && time + dt >= RELEASE) this.hero = sim.spawn(0, id, -1.7, Z);
    } else if (hero) {
      if (!this.fast && hero.strikes === 1) {
        hero.cd = Math.max(0, RELEASE - time);
        if (this.line && !this.reinforcements && time >= .78) this.ranks();
      }
      if (this.archer) {
        if (id === 151 && !this.casualty) this.casualty = sim.units.find(a=>a.summonName === '烈焰凤凰');
        if (this.casualty && this.casualty.age >= (id === 151 ? 1.18 : id === 253 ? .89 : 1.85)) {
          if (!Number.isFinite(this.impact)) {
            sim.onFx?.({ kind:'shot', from:this.archer, to:this.casualty, color:'#ffba68', sourceId:this.support });
            this.impact = time + .24;
          } else if (time >= this.impact) this.strikeCasualty();
        }
      }
    }
    sim.tick(dt);
  }
}
