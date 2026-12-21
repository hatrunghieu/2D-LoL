import { describe, expect, it } from 'vitest';
import { createDefault5v5Slots, RiftSimulation, WAVE_FIRST_TICK, type ProjectileEntity } from '../src/index.js';

function arena() {
  const sim = new RiftSimulation({
    seed: 22, slots: createDefault5v5Slots('blue', 'ahri', null), disableBots: true
  });
  sim.tick = WAVE_FIRST_TICK;
  sim.step();
  const hero = sim.getChampionBySlot(0);
  const enemy = sim.getChampionBySlot(5);
  const minion = sim.minions.find(m => m.team === 'red')!;
  const monster = sim.monsters.find(m => m.campKind === 'gromp')!;
  Object.assign(hero, { x: 3800, y: 4000 });
  Object.assign(enemy, { x: 4200, y: 4000 });
  Object.assign(minion, { x: 3930, y: 4000 });
  minion.cc.stunTicks = 100;
  Object.assign(monster, { x: 4050, y: 4000, homeX: 4050, homeY: 4000, alive: true, hp: monster.maxHp });
  // A deliberately long single step exposes ordering errors between unit types.
  function shoot(kind: ProjectileEntity['kind'], overrides: Partial<ProjectileEntity> = {}) {
    const p: ProjectileEntity = {
      id: 99999, kind, sourceId: hero.id, team: hero.team, x: hero.x, y: hero.y,
      dirX: 1, dirY: 0, speedPerTick: 500, radius: 15, damage: 100, damageType: 'physical',
      distanceTraveled: 0, maxRange: 500, hitIds: [], isAbility: true, targetId: null,
      returning: false, alive: true, ...overrides
    };
    sim.projectiles.push(p);
    sim.step();
    return p;
  }
  return { sim, hero, enemy, minion, monster, shoot };
}

describe('Projectile collision order and penetration', () => {
  it.each(['lee_q', 'ahri_e', 'ezreal_q', 'jinx_w', 'thresh_q'] as const)(
    '%s stops at the first eligible body, even in a single step', kind => {
      const { minion, monster, enemy, shoot } = arena();
      expect(shoot(kind).hitIds).toEqual([minion.id]);
      expect(minion.hp).toBeLessThan(minion.maxHp);
      expect(monster.hp).toBe(monster.maxHp);
      expect(enemy.hp).toBe(enemy.maxHp);
      minion.team = 'blue';
      expect(shoot(kind).hitIds).toEqual([monster.id]);
    }
  );

  it('roots the first two contacts and ignores a third', () => {
    const { minion, monster, enemy, shoot } = arena();
    expect(shoot('lux_q').hitIds).toEqual([minion.id, monster.id]);
    expect(monster.cc.rootTicks).toBeGreaterThan(0);
    expect(enemy.cc.rootTicks).toBe(0);
  });

  it('distinguishes champion-only, epic monster and piercing projectiles', () => {
    const { minion, monster, enemy, shoot } = arena();
    expect(shoot('jinx_r').hitIds).toEqual([enemy.id]);
    expect(shoot('ezreal_w').hitIds).toEqual([enemy.id]);
    monster.campKind = 'dragon';
    expect(shoot('ezreal_w').hitIds).toEqual([monster.id]);
    for (const kind of ['ezreal_r', 'yasuo_q3'] as const) {
      expect(shoot(kind).hitIds).toEqual([minion.id, monster.id, enemy.id]);
    }
  });

  it('skips untargetable and stasis champions but hits ghosted champions', () => {
    const { sim, enemy, shoot } = arena();
    const front = sim.getChampionBySlot(6);
    Object.assign(front, { x: 3900, y: 4000, untargetableTicks: 5 });
    expect(shoot('ezreal_w').hitIds).toEqual([enemy.id]);
    front.untargetableTicks = 0;
    front.stasisTicks = 5;
    expect(shoot('ezreal_w').hitIds).toEqual([enemy.id]);
    front.stasisTicks = 0;
    front.ghostTicks = 5;
    expect(shoot('ezreal_w').hitIds).toEqual([front.id]);
  });

  it('respects the range endpoint and blocks both returning and targeted shots at a wind wall', () => {
    const { sim, minion, enemy, shoot } = arena();
    expect(shoot('lee_q', { maxRange: 50 }).hitIds).toEqual([]);
    const orb = shoot('ahri_q');
    expect(orb.returning).toBe(true);
    const hp = minion.hp;
    sim.zones.push({
      id: 998, kind: 'yasuo_windwall', ownerId: enemy.id, team: 'red',
      x: 4000, y: 4000, dirX: 0, dirY: 1, radius: 160, expiresTick: sim.tick + 30
    });
    sim.step();
    expect(orb.alive).toBe(false);
    expect(minion.hp).toBe(hp);
    expect(shoot('ezreal_r').hitIds).toEqual([minion.id]);
    const before = enemy.hp;
    shoot('homing', { targetId: enemy.id });
    expect(enemy.hp).toBe(before);
    shoot('turret_bolt', { targetId: enemy.id });
    expect(enemy.hp).toBeLessThan(before);
  });
});

describe('Unit blocking and mobility', () => {
  it.each(['champion', 'minion', 'monster'] as const)('walks around a %s, but Ghost goes straight through', kind => {
    for (const ghost of [false, true]) {
      const { sim, hero, enemy, minion, monster } = arena();
      const blocker = { champion: enemy, minion, monster }[kind];
      enemy.y = minion.y = monster.y = 4400;
      Object.assign(blocker, { x: 3960, y: 4000 });
      hero.ghostTicks = ghost ? 90 : 0;
      sim.queueCommand({ slot: hero.slot, seq: 1, intent: 'move', x: 4230, y: 4000 });
      let closest = Infinity;
      for (let i = 0; i < 55; i++) {
        sim.step();
        closest = Math.min(closest, Math.hypot(hero.x - blocker.x, hero.y - blocker.y));
      }
      expect(hero.x).toBeGreaterThan(4200);
      if (ghost) expect(closest).toBeLessThan(20);
      else expect(closest).toBeGreaterThanOrEqual(hero.radius + blocker.radius - 6.1);
    }
  });

  it('crosses units over several ticks on a dash, while Flash arrives immediately', () => {
    const { sim, hero } = arena();
    const mage = sim.getChampionBySlot(2);
    Object.assign(mage, { x: 3800, y: 4000 });
    hero.y = 4300;
    mage.ranks.r = 1;
    mage.cc.rootTicks = 3;
    const mana = mage.resource;
    sim.queueCommand({ slot: 2, seq: 1, intent: 'cast_r', x: 4250, y: 4000 });
    sim.step();
    expect(mage.resource).toBe(mana);
    expect(mage.cd.r).toBe(0);
    mage.cc.rootTicks = 0;
    sim.queueCommand({ slot: 2, seq: 2, intent: 'cast_r', x: 4250, y: 4000 });
    sim.queueCommand({ slot: 0, seq: 1, intent: 'cast_d', x: 4100, y: 4300 });
    sim.step();
    expect(hero.x).toBe(4100);
    expect(hero.activeDash).toBeNull();
    expect(mage.x).toBe(3850);
    expect(mage.activeDash).not.toBeNull();
    for (let i = 0; i < 8; i++) sim.step();
    expect(mage.activeDash).toBeNull();
    expect(mage.x).toBeCloseTo(4250, -1);
  });

  it('tracks an allied minion during a shield dash', () => {
    const { sim, minion } = arena();
    const lee = sim.getChampionBySlot(1);
    Object.assign(lee, { x: 3800, y: 3900 });
    Object.assign(minion, { x: 4100, y: 3900, team: 'blue' });
    lee.ranks.w = 1;
    sim.queueCommand({ slot: 1, seq: 1, intent: 'cast_w', x: minion.x, y: minion.y });
    sim.step();
    expect(lee.activeDash?.followTargetId).toBe(minion.id);
    minion.y += 100;
    for (let i = 0; i < 9; i++) sim.step();
    expect(lee.activeDash).toBeNull();
    expect(Math.hypot(lee.x - minion.x, lee.y - minion.y)).toBeCloseTo(lee.radius + minion.radius, 1);
  });

  it('hits the selected target in transit and fires queued Q at the end of E', () => {
    const { sim, hero } = arena();
    const yasuo = sim.getChampionBySlot(7);
    Object.assign(yasuo, { x: 4100, y: 4000 });
    yasuo.ranks.q = yasuo.ranks.e = 1;
    sim.queueCommand({ slot: 7, seq: 1, intent: 'cast_e', targetId: hero.id });
    sim.queueCommand({ slot: 7, seq: 2, intent: 'cast_q' });
    sim.step();
    expect(yasuo.activeDash).not.toBeNull();
    expect(hero.hp).toBe(hero.maxHp);
    for (let i = 0; i < 6; i++) sim.step();
    expect(hero.hp).toBeLessThan(hero.maxHp);
    expect(yasuo.cd.q).toBe(0);
    const afterE = hero.hp;
    for (let i = 0; i < 4; i++) sim.step();
    expect(yasuo.x).toBeLessThan(hero.x);
    expect(yasuo.cd.q).toBeGreaterThan(0);
    expect(hero.hp).toBeLessThan(afterE);
  });

  it('pulls a champion over multiple steps even while airborne', () => {
    const { sim, hero, enemy } = arena();
    enemy.ranks.e = 1;
    enemy.x = 4150;
    sim.queueCommand({ slot: enemy.slot, seq: 1, intent: 'cast_e', x: hero.x, y: hero.y });
    sim.step();
    expect(hero.x).toBeGreaterThan(3800);
    expect(hero.x).toBeLessThan(3900);
    expect(hero.cc.airborneTicks).toBeGreaterThan(0);
    for (let i = 0; i < 8; i++) sim.step();
    expect(hero.activeDash).toBeNull();
    expect(hero.x).toBe(4065);
  });

  it('interrupts a follow dash on loss of its target without applying damage remotely', () => {
    const { sim, enemy } = arena();
    const lee = sim.getChampionBySlot(1);
    Object.assign(lee, { x: 3700, y: 4000, leeQMarkTargetId: enemy.id, leeQMarkTicks: 90 });
    lee.ranks.q = 1;
    sim.queueCommand({ slot: 1, seq: 1, intent: 'cast_q' });
    sim.step();
    expect(lee.activeDash).not.toBeNull();
    enemy.untargetableTicks = 4;
    sim.step();
    expect(lee.activeDash).toBeNull();
    expect(lee.x).toBeLessThan(3800);
    expect(enemy.hp).toBe(enemy.maxHp);
  });
});
