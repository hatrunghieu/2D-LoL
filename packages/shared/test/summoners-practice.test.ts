import { describe, expect, it } from 'vitest';
import {
  createDefault5v5Slots,
  RiftSimulation,
  SUMMONER_SPELLS
} from '../src/index.js';

describe('Summoner spells (Heal, Exhaust, Ghost) & Practice Mode', () => {
  it('Heal restores self and nearest wounded ally, grants MS buff, and respects Ignite Grievous Wounds', () => {
    const slots = createDefault5v5Slots('blue', 'lux', 4, 'flash', 'heal');
    const sim = new RiftSimulation({ seed: 101, slots, disableBots: true, disableWaves: true, disableJungle: true });
    const lux = sim.getChampionBySlot(4);
    const ally = sim.getChampionBySlot(3);
    lux.x = 4000; lux.y = 4000; lux.hp = 200;
    ally.x = 4150; ally.y = 4000; ally.hp = 200;
    ally.igniteTicks = 90;

    sim.queueCommand({ slot: 4, seq: 1, intent: 'cast_f' });
    sim.step();

    const baseHeal = 90 + lux.level * 18;
    expect(lux.hp).toBe(200 + baseHeal);
    expect(ally.hp).toBe(200 + Math.round(baseHeal * 0.6));
    expect(lux.healMsTicks).toBeGreaterThan(0);
    expect(ally.healMsTicks).toBeGreaterThan(0);
    expect(lux.cd.f).toBe(SUMMONER_SPELLS.heal.cooldownTicks);
  });

  it('Exhaust slows an enemy champion and reduces outgoing damage by 35%', () => {
    const slots = createDefault5v5Slots('blue', 'lux', 4, 'exhaust', 'flash');
    const sim = new RiftSimulation({ seed: 202, slots, disableBots: true, disableWaves: true, disableJungle: true });
    const lux = sim.getChampionBySlot(4);
    const enemy = sim.getChampionBySlot(5); // Garen
    lux.x = 4000; lux.y = 4000;
    enemy.x = 4100; enemy.y = 4000;

    // Measure normal basic attack hit
    const hpBeforeNormal = lux.hp;
    sim.queueCommand({ slot: 5, seq: 1, intent: 'attack', targetId: lux.id });
    for (let i = 0; i < 10; i++) sim.step();
    const normalDmg = hpBeforeNormal - lux.hp;
    expect(normalDmg).toBeGreaterThan(0);

    // Exhaust Garen, then measure hit again
    sim.queueCommand({ slot: 4, seq: 1, intent: 'cast_d', targetId: enemy.id });
    sim.step();
    expect(enemy.exhaustTicks).toBeGreaterThan(0);
    expect(enemy.cc.slowTicks).toBeGreaterThan(0);

    lux.hp = lux.maxHp;
    enemy.nextAttackReadyTick = sim.tick;
    const hpBeforeExh = lux.hp;
    sim.queueCommand({ slot: 5, seq: 2, intent: 'attack', targetId: lux.id });
    for (let i = 0; i < 10; i++) sim.step();
    const exhDmg = hpBeforeExh - lux.hp;
    expect(exhDmg).toBeLessThan(normalDmg * 0.72);
    expect(exhDmg).toBeGreaterThan(0);
  });

  it('Ghost boosts movement speed and extends duration by 4s on champion kill', () => {
    const slots = createDefault5v5Slots('blue', 'garen', 0, 'ghost', 'flash');
    const sim = new RiftSimulation({ seed: 303, slots, disableBots: true, disableWaves: true, disableJungle: true });
    const garen = sim.getChampionBySlot(0);
    const enemy = sim.getChampionBySlot(5);
    garen.x = 4000; garen.y = 4000;
    enemy.x = 4090; enemy.y = 4000; enemy.hp = 1;

    sim.queueCommand({ slot: 0, seq: 1, intent: 'cast_d' });
    sim.step();
    const ticksAfterCast = garen.ghostTicks;
    expect(ticksAfterCast).toBe(SUMMONER_SPELLS.ghost.durationTicks);

    // Verify faster movement while ghosting
    const startX = garen.x;
    sim.queueCommand({ slot: 0, seq: 2, intent: 'move', x: 4600, y: 4000 });
    for (let i = 0; i < 15; i++) sim.step();
    expect(garen.x - startX).toBeGreaterThan(garen.stats.moveSpeed * 0.5 * 1.2);

    // Kill enemy champion -> Ghost duration extends by +120 ticks (+4s)
    garen.x = 4020; garen.y = 4000;
    enemy.x = 4090; enemy.y = 4000; enemy.hp = 1;
    const beforeKill = garen.ghostTicks;
    sim.queueCommand({ slot: 0, seq: 3, intent: 'attack', targetId: enemy.id });
    for (let i = 0; i < 12; i++) sim.step();
    expect(enemy.alive).toBe(false);
    expect(garen.ghostTicks).toBeGreaterThan(beforeKill + 90);
  });

  it('supports Practice Mode commands only when practiceMode is enabled', () => {
    // Normal match must ignore practice intents
    const normalSim = new RiftSimulation({ seed: 1, disableBots: true, disableWaves: true });
    const normalHero = normalSim.getChampionBySlot(2);
    const startGold = normalHero.gold;
    normalSim.queueCommand({ slot: 2, seq: 1, intent: 'practice_gold' });
    normalSim.queueCommand({ slot: 2, seq: 2, intent: 'practice_level' });
    normalSim.step();
    expect(normalHero.gold).toBe(startGold);
    expect(normalHero.level).toBe(1);

    // Practice match enables all sandbox tools
    const pracSim = new RiftSimulation({ seed: 1, disableBots: true, practiceMode: true });
    const hero = pracSim.getChampionBySlot(2);
    hero.cd.q = 180;
    hero.hp = 100;
    pracSim.queueCommand({ slot: 2, seq: 1, intent: 'practice_gold' });
    pracSim.queueCommand({ slot: 2, seq: 2, intent: 'practice_level' });
    pracSim.queueCommand({ slot: 2, seq: 3, intent: 'practice_refresh' });
    pracSim.queueCommand({ slot: 2, seq: 4, intent: 'practice_dummy', x: 4200, y: 4000 });
    pracSim.queueCommand({ slot: 2, seq: 5, intent: 'practice_toggle_minions' });
    pracSim.queueCommand({ slot: 2, seq: 6, intent: 'practice_teleport', x: 4000, y: 4000 });
    pracSim.step();

    expect(hero.gold).toBe(startGold + 5000);
    expect(hero.level).toBe(2);
    expect(hero.cd.q).toBe(0);
    expect(hero.hp).toBe(hero.maxHp);
    expect(hero.x).toBe(4000);
    expect(hero.y).toBe(4000);
    const dummy = pracSim.champions.find((c) => c.playerName === 'Target Dummy');
    expect(dummy).toBeDefined();
    expect(dummy?.maxHp).toBe(10000);
    expect(pracSim.getTeamSnapshot('blue').wavesEnabled).toBe(false);
    expect(pracSim.getTeamSnapshot('blue').practiceMode).toBe(true);
  });
});
