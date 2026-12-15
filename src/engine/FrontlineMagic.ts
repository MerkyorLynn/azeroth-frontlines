import { SKILLS, skillCooldown } from '../data/skills';
import { postRadius } from '../data/talents';
import { clampGroundPositionOutOfRiver, distance, type Point } from './geometry';
import type { Actor, CombatSim } from './CombatSim';

const POST_LIFE = 14, EGG_TIME = 3, RECALL_WINDOW = 6, EPS = 1e-8;
interface Path extends Point {
  dx: number;
  dz: number;
  length: number;
  width: number;
}
interface ReturnFlight extends Path {
  owner: Actor;
  at: number;
  power: number;
}
function inside(v: Point, path: Path) {
  const x = v.x - path.x, z = v.z - path.z;
  const along = path.dx * x + path.dz * z;
  return along >= 0 && along <= path.length && Math.abs(x * path.dz - z * path.dx) <= path.width;
}

// Clocks run on simulation time. Work lists contain only actual outstanding effects,
// never a copy of the army. The renderer observes state and cannot resolve hits.
export class FrontlineMagic {
  readonly posts: Actor[] = [];
  private readonly eggs: Actor[] = [];
  private readonly sheep: Actor[] = [];
  private readonly flights: ReturnFlight[] = [];
  private readonly fallen: Actor[] = [];
  constructor(private readonly sim: CombatSim) {}

  deployPost(a: Actor) {
    a.range = postRadius(a.mask);
    a.speed = a.shield = a.skillCD = 0;
    this.posts.push(a);
    this.pulse(a);
  }

  aura(a: Actor, id: 154 | 254) {
    if (!this.posts.length || !a.unit || a.fixed) return false;
    for (const p of this.posts)
      if (p.side === a.side && p.unit!.id === id && p.hp > 0 && distance(a, p) <= p.range) return true;
    return false;
  }

  private pulse(a: Actor) {
    const id = a.unit!.id, spec = SKILLS[id];
    a.skillCD += skillCooldown(spec, 3, a.has(3));
    if (id === 254) for (const v of this.sim.units) {
      if (v.side !== a.side || v.fixed || v.hp <= 0 || distance(a, v) > a.range) continue;
      v.silence = v.slowTime = v.slow = 0;
    }
    this.sim.onWeapon?.(a.unit, a.x, true);
    this.sim.onMetric?.('skill', id, a.side);
    this.sim.onFx?.({ kind: 'hit', from: a, to: a, signature: id, color: spec.color!, text: spec.name });
    this.sim.ring(a, spec.color!, a.range);
  }

  tick(dt: number) {
    const now = this.sim.elapsed;
    let keep = 0;
    for (const p of this.posts) {
      p.hp = p.age + dt + EPS >= POST_LIFE ? 0 : Math.max(0, p.hp - dt * p.maxHp / POST_LIFE);
      if (!p.hp) continue;
      if (p.skillCD <= dt + EPS) this.pulse(p);
      this.posts[keep++] = p;
    }
    if (keep !== this.posts.length) this.posts.length = keep;
    keep = 0;
    for (const a of this.sheep) {
      a.morph = a.morph <= dt + EPS ? 0 : a.morph - dt;
      if (a.hp && a.morph) this.sheep[keep++] = a;
    }
    if (keep !== this.sheep.length) this.sheep.length = keep;
    keep = 0;
    for (const a of this.fallen) if (a.fallenAt + RECALL_WINDOW + EPS >= now) this.fallen[keep++] = a;
    if (keep !== this.fallen.length) this.fallen.length = keep;
    keep = 0;
    for (const a of this.eggs) {
      if (!a.hp) continue;
      if (a.hatchAt > now + EPS) this.eggs[keep++] = a;
      else this.hatch(a);
    }
    if (keep !== this.eggs.length) this.eggs.length = keep;
    keep = 0;
    for (const path of this.flights) {
      if (path.at > now + EPS) this.flights[keep++] = path;
      else this.sweep(path);
    }
    if (keep !== this.flights.length) this.flights.length = keep;
  }

  // The same entity survives the transition. No extra ledger entry, kill, refund or summon.
  incubate(a: Actor) {
    a.summonName = '浴火金卵';
    a.hatchAt = this.sim.elapsed + EGG_TIME;
    a.maxHp = a.hp = a.maxHp * .25;
    // Membership can change between summoning and the lethal hit. Check the
    // live pair when the ward is actually granted, never cache it on the bird.
    a.shield = 0;
    for (const ally of this.sim.units) {
      if (ally.side === a.side && ally.hp > 0 && ally.bondFull && ally.bonded(8)) {
        a.shield = .25 * a.maxHp;
        break;
      }
    }
    a.burn = undefined;
    a.moving = a.charging = a.casting = false;
    a.windup = a.swing = a.followThrough = a.vx = a.vz = 0;
    this.unlink(a);
    clampGroundPositionOutOfRiver(a);
    this.eggs.push(a);
    this.sim.onFx?.({ kind: 'hit', from: a, text: '浴火金卵 · 3秒', color: '#ffdc5a' });
    this.sim.ring(a, '#ffd85a', 1.15);
  }

  private hatch(a: Actor) {
    a.hatchAt = -1;
    a.summonName = '烈焰凤凰';
    a.age = 0;
    a.maxHp = a.hp = a.maxHp * 4;
    a.shield = a.slow = a.slowTime = a.stun = a.root = 0;
    a.burn = undefined;
    a.cd = .35;
    this.sim.onMetric?.('revive', 151, a.side);
    this.sim.onFx?.({ kind: 'hit', from: a, text: '浴火重生', color: '#ffb63a' });
    this.sim.ring(a, '#ff9330', 2.5);
    for (const v of this.sim.units) {
      if (this.sim.eligible(a, v) && distance(a, v) <= 2.5) this.ignite(a, v, a.atk * 1.3);
    }
  }

  private ignite(a: Actor, v: Actor, power: number) {
    this.sim.damage(a, v, power, '', 'skill');
    if (v.hp > 0 && !v.egg) v.burn = { source: a, damage: a.atk * .18, next: .5, remaining: 3 };
  }

  cluster(a: Actor, fallback: Actor) {
    const radius = SKILLS[151].radius!;
    let best = fallback, score = 0;
    for (const center of this.sim.units) {
      if (!this.sim.eligible(a, center) || distance(a, center) > a.range) continue;
      let count = 0;
      for (const v of this.sim.units)
        if (this.sim.eligible(a, v) && distance(center, v) <= radius) count++;
      if (count > score || (count === score && center === fallback)) { best = center; score = count; }
    }
    return best;
  }

  cast(a: Actor, target: Actor, atk: number) {
    const id = a.unit!.id;
    if (id < 151 || (id > 153 && id < 251) || id > 253) return false;
    const spec = SKILLS[id], power = atk * spec.mult! / 100;
    switch (id) {
      case 151:
        this.sim.ring(target, '#ff8223', spec.radius!);
        if (!target.unit) this.ignite(a, target, power);
        for (let i = 0, end = this.sim.units.length; i < end; i++) {
          const v = this.sim.units[i];
          if (this.sim.eligible(a, v) && distance(target, v) <= spec.radius!) this.ignite(a, v, power);
        }
        if (this.sim.summon(a, 151, '烈焰凤凰')) this.sim.onMetric?.('summon', id, a.side);
        break;
      case 152:
      case 251: {
        const d = distance(a, target), length = Math.max(d, a.range + .8);
        const dx = d ? (target.x - a.x) / d : 0;
        const dz = d ? (target.z - a.z) / d : a.side ? 1 : -1;
        const width = spec.radius!;
        if (id === 251) this.breath(a, { x: a.x, z: a.z, length, width, dx, dz }, power);
        else {
          // Freeze both endpoints at launch. Actors can move out of (or into) the return pass.
          const end = { x: a.x + dx * length, z: a.z + dz * length };
          const flight = { x: a.x, z: a.z, length, width, dx, dz, owner: a, at: this.sim.elapsed + .4, power: power * .5 };
          this.sim.onFx?.({ kind: 'shot', from: a, to: end, color: spec.color!, size: 8, sourceId: 152 });
          this.sweep(flight);
          this.flights.push(flight);
        }
        break;
      }
      case 153: this.mirror(a, target, power); break;
      case 252: this.ravens(a, target, power); break;
      case 253: this.judgment(a, target, power); break;
    }
    return true;
  }

  private sweep(path: ReturnFlight) {
    const a = path.owner;
    for (let i = 0, end = this.sim.units.length; i < end; i++) {
      const v = this.sim.units[i];
      if (this.sim.eligible(a, v) && inside(v, path)) this.sim.damage(a, v, path.power, '', 'skill');
    }
    for (const v of this.sim.towers)
      if (this.sim.eligible(a, v) && inside(v, path)) this.sim.damage(a, v, path.power, '', 'skill');
  }

  private breath(a: Actor, path: Path, power: number) {
    const ward = .15 * (a.bonded(9) ? 1.16 : 1);
    for (let i = 0, end = this.sim.units.length; i < end; i++) {
      const v = this.sim.units[i];
      if (v.hp <= 0 || !inside(v, path)) continue;
      if (v.side !== a.side) {
        if (this.sim.eligible(a, v)) this.ignite(a, v, power);
      } else if (!v.fixed) {
        this.sim.heal(a, v, power * .5);
        v.shield = Math.max(v.shield, v.maxHp * ward);
        this.sim.ring(v, '#ffdf74', .85);
      }
    }
    for (const v of this.sim.towers)
      if (this.sim.eligible(a, v) && inside(v, path)) this.ignite(a, v, power);
  }

  private unlink(v: Actor) {
    if (v.linked?.linked === v) {
      v.linked.linked = undefined;
      v.linked.linkUntil = 0;
    }
    v.linked = undefined;
    v.linkUntil = 0;
  }

  private mirror(a: Actor, target: Actor, power: number) {
    let other: Actor | undefined, best = SKILLS[153].radius!;
    const through = this.sim.elapsed + 4;
    for (const v of this.sim.units) {
      if (v.hp <= 0 || v.fixed) continue;
      if (v.side === a.side) {
        if (distance(a, v) > SKILLS[153].radius!) continue;
        v.drainUntil = through;
        v.drainRate = a.bonded(8) && a.bondFull ? .2 : .1;
      } else if (v !== target && this.sim.eligible(a, v)) {
        const gap = distance(target, v);
        if (gap <= best) { best = gap; other = v; }
      }
    }
    this.sim.ring(a, '#fb437f', SKILLS[153].radius!);
    this.sim.damage(a, target, power, '', 'skill');
    if (!other || !target.unit || target.fixed || target.hp <= 0 || other.hp <= 0) return;
    this.unlink(target);
    this.unlink(other);
    target.linked = other;
    other.linked = target;
    target.linkUntil = other.linkUntil = through;
    this.sim.onFx?.({ kind: 'shot', from: target, to: other, color: '#ff2966', size: 5, sourceId: 153, chain: true });
  }

  private ravens(a: Actor, target: Actor, power: number) {
    const spec = SKILLS[252];
    let prior: Actor | undefined, hit = target;
    for (let jump = 0; jump < spec.count!; jump++) {
      this.sim.damage(a, hit, power, '', 'skill');
      if (jump === spec.count! - 1) break;
      let next: Actor | undefined, best = spec.radius!;
      for (const v of this.sim.units) {
        if (v === hit || v === prior || !this.sim.eligible(a, v)) continue;
        const d = distance(hit, v);
        if (d <= best) { next = v; best = d; }
      }
      if (!next) break;
      this.sim.onFx?.({ kind: 'shot', from: hit, to: next, color: spec.color!, size: 5, sourceId: 252, chain: true });
      prior = hit;
      hit = next;
      power *= .8;
    }
    // Threat is current DPS weighted by card quality and readiness to cast, not spawn order.
    let victim: Actor | undefined, best = 0;
    for (const v of this.sim.units) {
      if (v.unit!.rarity < 3 || v.boss || v.fixed || v.summonName || !this.sim.eligible(a, v) ||
          v.morphImmuneUntil > this.sim.elapsed + EPS || distance(a, v) > a.range) continue;
      const threat = v.atk / v.interval * (1 + v.unit!.rarity * .15) * (v.canCast(.5) ? 1.35 : 1);
      if (threat > best) { best = threat; victim = v; }
    }
    if (!victim) return;
    victim.morph = 2.2;
    victim.morphImmuneUntil = this.sim.elapsed + 3.2;
    victim.run = victim.windup = victim.swing = victim.followThrough = 0;
    victim.casting = victim.charging = false;
    this.sheep.push(victim);
    this.sim.onFx?.({ kind: 'hit', from: victim, text: '变形 · 绵羊', color: '#d7c7ff' });
    this.sim.ring(victim, '#ad8eff', 1.2);
  }

  remember(v: Actor) {
    v.fallenAt = this.sim.elapsed;
    this.fallen.push(v);
  }

  private judgment(a: Actor, target: Actor, power: number) {
    const spec = SKILLS[253];
    this.sim.ring(target, '#e65044', spec.radius!);
    this.sim.ring(a, '#ffe599', spec.radius!);
    if (!target.unit) this.sim.damage(a, target, power, '', 'skill');
    for (let i = 0, end = this.sim.units.length; i < end; i++) {
      const v = this.sim.units[i];
      if (v.side === a.side) {
        if (distance(a, v) <= spec.radius!) this.sim.heal(a, v, v.maxHp * spec.healPct! / 100);
      } else if (distance(target, v) <= spec.radius!) this.sim.damage(a, v, power, '', 'skill');
    }
    if (!a.hp || this.sim.result) return;
    let best = -1, value = 0;
    for (let i = 0; i < this.fallen.length; i++) {
      const v = this.fallen[i];
      if (v.side !== a.side || v.fallenAt + RECALL_WINDOW + EPS < this.sim.elapsed) continue;
      // Lexicographic order: cost, rarity, level, then most recent casualty.
      const score = v.unit!.elixirCost * 100 + v.unit!.rarity * 16 + v.level;
      if (score >= value) { best = i; value = score; }
    }
    if (best < 0) return;
    const lost = this.fallen[best];
    const body = this.sim.spawn(a.side, lost.unit!.id, a.x + (a.x > 0 ? -.95 : .95), a.z, false, '', true);
    if (!body) return;
    this.fallen.splice(best, 1);
    body.hp = body.maxHp * .5;
    body.shield = a.bonded(9) && a.bondFull ? body.maxHp * .15 * 1.16 : 0;
    this.sim.onMetric?.('revive', body.unit!.id, body.side);
    this.sim.ring(body, '#ffea8b', 1.6);
    this.sim.onFx?.({ kind: 'hit', from: body, text: '圣光唤回', color: '#ffe79d' });
  }

  reset() {
    this.posts.length = this.eggs.length = this.sheep.length = this.flights.length = this.fallen.length = 0;
  }
}
