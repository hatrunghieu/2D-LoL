import { describe, expect, it } from 'vitest';
import {
  applyTenacity,
  BACKDOOR_GRACE_TICKS,
  computeEffectiveMoveSpeed,
  computeEffectiveResist,
  computeMitigatedDamage,
  computeStatAtLevel,
  createDefault5v5Slots,
  RiftSimulation,
  WAVE_FIRST_TICK
} from '../src/index.js';

function sandbox() {
  return new RiftSimulation({
    seed: 77,
    slots: createDefault5v5Slots('blue', 'ezreal', null),
    disableBots: true,
    disableWaves: true,
    disableJungle: true
  });
}

describe('Authentic LoL Mechanics Audit & Bug Fixes', () => {
  it('applies nonlinear stat growth, MS soft caps (415/490/220), 4-step penetration, and negative resist', () => {
    // Level 1 returns exact base; Level 18 scales using Riot growth curve (~17 * 1.0 = 17.0 total growth)
    expect(computeStatAtLevel(600, 100, 1)).toBe(600);
    expect(computeStatAtLevel(600, 100, 2)).toBeCloseTo(672, 1);
    expect(computeStatAtLevel(600, 100, 18)).toBeCloseTo(2300, 1);

    // Movement Speed soft caps
    expect(computeEffectiveMoveSpeed(350)).toBe(350);
    expect(computeEffectiveMoveSpeed(450)).toBeCloseTo(450 * 0.8 + 83, 2);
    expect(computeEffectiveMoveSpeed(600)).toBeCloseTo(600 * 0.5 + 230, 2);
    expect(computeEffectiveMoveSpeed(100)).toBeCloseTo(110 + 50, 2);

    // 4-step pen/reduction order: 100 base - 10 flat -> 90 * 0.8 (20% red) -> 72 * 0.7 (30% pen) -> 50.4 - 15 flat -> 35.4
    expect(computeEffectiveResist(100, 10, 0.2, 0.3, 15)).toBeCloseTo(35.4, 2);
    // Negative resist amplifies damage (e.g. -25 armor -> 120% damage)
    expect(computeMitigatedDamage(100, -25)).toBe(120);
    // Flat pen cannot drop resist below 0
    expect(computeEffectiveResist(10, 0, 0, 0, 50)).toBe(0);
    // Tenacity reduces ticks multiplicatively
    expect(applyTenacity(100, 0.3)).toBe(70);
  });

  it('cancels Recall on direct HP damage but preserves it when fully absorbed by a shield', () => {
    const sim = sandbox();
    const ahri = sim.getChampionBySlot(2);
    const enemy = sim.getChampionBySlot(5);
    ahri.x = 4000; ahri.y = 4000;
    enemy.x = 4100; enemy.y = 4000;

    // Case 1: shielded hit (0 HP lost) keeps Recall active
    ahri.shield = 500;
    ahri.shieldTicks = 120;
    sim.queueCommand({ slot: 2, seq: 1, intent: 'recall' });
    sim.step();
    expect(ahri.recallEndTick).not.toBeNull();
    sim.queueCommand({ slot: 5, seq: 1, intent: 'attack', targetId: ahri.id });
    for (let i = 0; i < 10; i++) sim.step();
    expect(ahri.recallEndTick).not.toBeNull();

    // Case 2: unshielded hit interrupts Recall immediately
    ahri.shield = 0;
    enemy.nextAttackReadyTick = sim.tick;
    sim.queueCommand({ slot: 5, seq: 2, intent: 'attack', targetId: ahri.id });
    for (let i = 0; i < 10; i++) sim.step();
    expect(ahri.recallEndTick).toBeNull();
  });

  it('applies Lifesteal & Red Buff burn/slow on ranged basic attacks and respects Grievous Wounds', () => {
    const sim = sandbox();
    const ez = sim.getChampionBySlot(3);
    const enemy = sim.getChampionBySlot(5);
    ez.x = 4000; ez.y = 4000;
    ez.hp = 300;
    ez.items[0] = 'deaths_dance'; // +8% Lifesteal
    ez.redBuffTicks = 200;
    sim.refreshChampionStats(ez);
    enemy.x = 4350; enemy.y = 4000;

    sim.queueCommand({ slot: 3, seq: 1, intent: 'attack', targetId: enemy.id });
    for (let i = 0; i < 20; i++) sim.step();

    expect(ez.hp).toBeGreaterThan(300); // ranged Lifesteal worked!
    expect(enemy.cc.slowTicks).toBeGreaterThan(0); // ranged Red Buff slow applied
    expect(enemy.redBurnTicks).toBeGreaterThan(0); // ranged Red Buff True Damage burn applied
    const hpAfterHit = enemy.hp;
    for (let i = 0; i < 35; i++) sim.step();
    expect(enemy.hp).toBeLessThan(hpAfterHit); // burn ticked true damage
  });

  it('transfers Blue and Red Buffs to killer champion on kill', () => {
    const sim = sandbox();
    const killer = sim.getChampionBySlot(0);
    const victim = sim.getChampionBySlot(5);
    killer.x = 4000; killer.y = 4000;
    victim.x = 4090; victim.y = 4000;
    victim.hp = 1;
    victim.blueBuffTicks = 500;
    victim.redBuffTicks = 500;

    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: victim.id });
    for (let i = 0; i < 10; i++) sim.step();

    expect(victim.alive).toBe(false);
    expect(killer.blueBuffTicks).toBeGreaterThan(0);
    expect(killer.redBuffTicks).toBeGreaterThan(0);
  });

  it('enforces Backdoor Protection (-80% turret damage without lane minions)', () => {
    const sim = sandbox();
    const garen = sim.getChampionBySlot(0);
    const turret = sim.structures.find((s) => s.team === 'red' && s.lane === 'mid' && s.tier === 'outer')!;
    turret.invulnerable = false;
    garen.x = turret.x - 100;
    garen.y = turret.y;
    sim.tick = BACKDOOR_GRACE_TICKS + 10;

    // Solo hit without minions -> heavily reduced (-80%)
    const hpBeforeSolo = turret.hp;
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: turret.id });
    for (let i = 0; i < 10; i++) sim.step();
    const soloDmg = hpBeforeSolo - turret.hp;
    expect(soloDmg).toBeLessThan(25);

    // Spawn allied minion right next to turret -> protection drops immediately
    sim.minions.push({
      id: 99999,
      kind: 'minion',
      minionKind: 'melee',
      team: 'blue',
      lane: 'mid',
      waypointIndex: 0,
      x: turret.x - 60,
      y: turret.y,
      facingX: 1,
      facingY: 0,
      radius: 16,
      hp: 400,
      maxHp: 400,
      damage: 18,
      reach: 120,
      armor: 0,
      alive: true,
      targetId: null,
      nextAttackReadyTick: 0,
      pendingAttack: null,
      cc: { stunTicks: 0, rootTicks: 0, silenceTicks: 0, slowPct: 0, slowTicks: 0, charmTicks: 0, charmSourceId: null, airborneTicks: 0 },
      revealTicksLeft: 0,
      markedByLeeQOwnerId: null,
      markedByLeeQTicks: 0,
      markedByLuxPOwnerId: null,
      markedByLuxPTicks: 0
    });
    garen.nextAttackReadyTick = sim.tick;
    const hpWithWave = turret.hp;
    sim.queueCommand({ slot: 0, seq: 2, intent: 'attack', targetId: turret.id });
    for (let i = 0; i < 10; i++) sim.step();
    const waveDmg = hpWithWave - turret.hp;
    expect(waveDmg).toBeGreaterThan(soloDmg * 3);
  });

  it('reduces Root duration with Mercury Treads Tenacity while keeping Airborne immune', () => {
    const sim = sandbox();
    const lux = sim.getChampionBySlot(4);
    const bare = sim.getChampionBySlot(5);
    const merc = sim.getChampionBySlot(6);
    lux.level = 2; lux.skillPoints = 1;
    sim.queueCommand({ slot: 4, seq: 1, intent: 'level_up', ability: 'q' });
    merc.items[0] = 'mercs';
    sim.refreshChampionStats(merc);
    expect(merc.stats.tenacity).toBeCloseTo(0.3, 2);

    lux.x = 4000; lux.y = 4000;
    bare.x = 4200; bare.y = 4000;
    merc.x = 4320; merc.y = 4000;

    sim.queueCommand({ slot: 4, seq: 2, intent: 'cast_q', x: 4600, y: 4000 });
    for (let i = 0; i < 12; i++) sim.step();
    expect(merc.cc.rootTicks).toBeGreaterThan(0);
    expect(bare.cc.rootTicks).toBeGreaterThan(merc.cc.rootTicks + 8);
  });

  it('pays Shutdown Bounty on 3+ kill streak and splits 50% Assist Pool across assisters', () => {
    const sim = sandbox();
    sim.firstBloodClaimed = true; // isolate base 300g + bounty without +100 FB bonus
    const killer = sim.getChampionBySlot(0);
    const asst1 = sim.getChampionBySlot(1);
    const asst2 = sim.getChampionBySlot(2);
    const victim = sim.getChampionBySlot(5);

    sim.tick = WAVE_FIRST_TICK - 10; // avoid passive gold tick overlap & keep lastDamagers fresh
    killer.x = 4000; killer.y = 4000;
    victim.x = 4090; victim.y = 4000;
    victim.hp = 1;
    victim.killStreak = 3; // +150g shutdown bounty!
    victim.lastDamagers = [
      { champId: asst1.id, tick: sim.tick },
      { champId: asst2.id, tick: sim.tick }
    ];

    const killerGold0 = killer.gold;
    const asst1Gold0 = asst1.gold;
    const asst2Gold0 = asst2.gold;
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: victim.id });
    for (let i = 0; i < 10; i++) {
      if (!victim.alive) break;
      sim.step();
    }

    expect(victim.alive).toBe(false);
    // Killer receives 300g base + 150g shutdown = +450g (excluding any passive tick)
    expect(killer.gold - killerGold0).toBeGreaterThanOrEqual(450);
    expect(killer.gold - killerGold0).toBeLessThanOrEqual(456);
    // Two assisters split 50% of 300g = 150g / 2 = +75g each!
    expect(asst1.gold - asst1Gold0).toBeGreaterThanOrEqual(75);
    expect(asst1.gold - asst1Gold0).toBeLessThanOrEqual(81);
    expect(asst2.gold - asst2Gold0).toBeGreaterThanOrEqual(75);
    expect(asst2.gold - asst2Gold0).toBeLessThanOrEqual(81);
    const killEv = sim.lastTickEvents.find((e) => e.type === 'kill_champ');
    expect(killEv && killEv.type === 'kill_champ' && killEv.bountyGold).toBe(150);
  });
});
