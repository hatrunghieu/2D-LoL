import { describe, expect, it } from 'vitest';
import {
  BARON_FIRST_TICK,
  createDefault5v5Slots,
  FOUNTAIN_RADIUS,
  getTeamFountain,
  RiftSimulation,
  TICK_RATE,
  WAVE_FIRST_TICK
} from '../src/index.js';

function makeSim() {
  return new RiftSimulation({
    seed: 2027,
    slots: createDefault5v5Slots('blue', 'ezreal', 3),
    disableBots: true
  });
}

describe('Complete LoL Mechanics (Items, Jungle, Objectives, Combat, Surrender)', () => {
  it('supports Spellblade (Trinity Force), Kraken Slayer 3rd hit, and RFC bonus range', () => {
    const sim = makeSim();
    const ez = sim.getChampionBySlot(3);
    const enemy = sim.getChampionBySlot(5); // Darius
    ez.x = 5000;
    ez.y = 5000;
    ez.ranks = { q: 1, w: 1, e: 1, r: 1 };
    ez.resource = ez.maxResource;
    ez.items = ['trinity_force', 'kraken_slayer', 'rapid_firecannon', null, null, null];
    sim.refreshChampionStats(ez);

    // Cast Q -> arms Spellblade
    sim.queueCommand({ slot: 3, seq: 1, intent: 'cast_q', x: 5400, y: 5000 });
    sim.step();
    expect(ez.spellbladeReady).toBe(true);

    // Rapid Firecannon full charge triggers bonus magic damage and resets charge
    ez.rfcCharge = 100;
    enemy.x = 5300;
    enemy.y = 5000;
    const hp0 = enemy.hp;
    (sim as any).releaseChampBasic(ez, enemy, []);
    expect(ez.spellbladeReady).toBe(false);
    expect(ez.trinityMsTicks).toBeGreaterThan(0);
    expect(ez.rfcCharge).toBe(0);
    expect(ez.krakenCount).toBe(1);
    expect(enemy.hp).toBeLessThan(hp0);

    // 2nd & 3rd hit -> Kraken Slayer fires on 3rd hit
    const evs: any[] = [];
    (sim as any).releaseChampBasic(ez, enemy, evs);
    (sim as any).releaseChampBasic(ez, enemy, evs);
    expect(ez.krakenCount).toBe(0);
    expect(evs.some((e) => e.type === 'vfx' && e.kind === 'kraken_proc')).toBe(true);
  });

  it('supports Banshee spell shield, Luden splash, Liandry burn, Rylai slow', () => {
    const sim = makeSim();
    const ahri = sim.getChampionBySlot(2);
    const enemy = sim.getChampionBySlot(5);
    const allyNear = sim.getChampionBySlot(6);
    ahri.items = ['ludens', 'liandrys', 'rylais', null, null, null];
    enemy.items = ['banshees', null, null, null, null, null];
    sim.refreshChampionStats(ahri);
    sim.refreshChampionStats(enemy);
    enemy.x = 5000;
    enemy.y = 5000;
    allyNear.x = 5100;
    allyNear.y = 5000;

    // 1st ability blocked by Banshee's Veil
    const hpBlocked = enemy.hp;
    const evs1: any[] = [];
    (sim as any).applyDamage(ahri.id, 'blue', enemy, 250, 'magic', true, false, evs1);
    expect(enemy.hp).toBe(hpBlocked);
    expect(enemy.bansheeCdTicks).toBeGreaterThan(0);
    expect(evs1.some((e) => e.kind === 'banshee_pop')).toBe(true);

    // 2nd ability hits -> applies Rylai slow, Liandry burn, and Luden splash
    const nearHp = allyNear.hp;
    const evs2: any[] = [];
    (sim as any).applyDamage(ahri.id, 'blue', enemy, 150, 'magic', true, false, evs2);
    expect(enemy.cc.slowTicks).toBeGreaterThan(0);
    expect(enemy.liandryBurnTicks).toBeGreaterThan(0);
    expect(ahri.ludensCdTicks).toBeGreaterThan(0);
    expect(allyNear.hp).toBeLessThan(nearHp);
    expect(evs2.some((e) => e.kind === 'ludens_proc')).toBe(true);
  });

  it('supports Death Dance stagger+heal, Thornmail reflect+GW, Spirit Visage, Warmogs, Locket, Jungle Blade, Support Atlas', () => {
    const sim = makeSim();
    const garen = sim.getChampionBySlot(0);
    const enemy = sim.getChampionBySlot(5);
    garen.items = ['deaths_dance', 'thornmail', 'spirit_visage', 'warmogs', 'locket', null];
    sim.refreshChampionStats(garen);
    garen.x = 5000;
    garen.y = 5000;
    enemy.x = 5050;
    enemy.y = 5000;

    // Death's Dance stores 25% dmg & Thornmail reflects + applies Grievous Wounds
    (sim as any).applyDamage(enemy.id, 'red', garen, 400, 'physical', false, false, []);
    expect(garen.ddBleedPool).toBeGreaterThan(0);
    expect(enemy.grievousTicks).toBeGreaterThan(0);

    // Spirit Visage +25% heal bonus
    garen.hp = 500;
    const healed = (sim as any).healChampion(garen, 200);
    expect(healed).toBe(250);

    // Locket active shields nearby allies
    const ez = sim.getChampionBySlot(3);
    ez.x = 5100;
    ez.y = 5000;
    sim.queueCommand({ slot: 0, seq: 1, intent: 'use_item', itemSlot: 4 });
    sim.step();
    expect(garen.locketCdTicks).toBeGreaterThan(0);
    expect(ez.shield).toBeGreaterThan(0);

    // Warmog's regenerates HP after 6s out of combat
    garen.maxHp = 2200;
    garen.hp = 1000;
    garen.lastDamagedByChampTick = sim.tick - 200;
    sim.tick = 30;
    sim.step();
    expect(garen.hp).toBeGreaterThan(1000);

    // Support Atlas adds +3 extra gold/sec
    ez.items = ['support_atlas', null, null, null, null, null];
    const g0 = ez.gold;
    sim.tick = 60;
    sim.step();
    expect(ez.gold).toBeGreaterThanOrEqual(g0 + 6);
  });

  it('includes Gromp, Krugs, Scuttler Shrine, Rift Herald siege, and Elder Dragon execute', () => {
    const sim = makeSim();
    expect(sim.monsters.some((m) => m.campKind === 'gromp')).toBe(true);
    expect(sim.monsters.some((m) => m.campKind === 'krugs')).toBe(true);
    expect(sim.monsters.some((m) => m.campKind === 'scuttler')).toBe(true);

    const lee = sim.getChampionBySlot(1);
    lee.items = ['jungle_blade', null, null, null, null, null];

    // Kill Scuttler -> spawns scuttler_shrine zone
    const scuttler = sim.monsters.find((m) => m.campKind === 'scuttler')!;
    scuttler.alive = true;
    scuttler.hp = 10;
    (sim as any).applyDamage(lee.id, 'blue', scuttler, 100, 'true', false, false, []);
    expect(sim.zones.some((z) => z.kind === 'scuttler_shrine' && z.team === 'blue')).toBe(true);

    // Baron pit starts as Rift Herald -> killing slams unlocked enemy turret
    const herald = sim.monsters.find((m) => m.campId === 'baron')!;
    expect(herald.campKind).toBe('herald');
    const outer = sim.structures.find((s) => s.team === 'red' && s.structureKind === 'turret' && s.tier === 'outer')!;
    const turretHp0 = outer.hp;
    herald.alive = true;
    herald.hp = 10;
    (sim as any).applyDamage(lee.id, 'blue', herald, 100, 'true', false, false, []);
    expect(outer.hp).toBeLessThan(turretHp0);

    // At 10:00 Baron pit transitions to Baron Nashor
    sim.tick = BARON_FIRST_TICK;
    sim.step();
    expect(herald.campKind).toBe('baron');

    // Elder Dragon spawns after 4 dragons -> execute below 20% HP
    sim.blueDragons = 4;
    const drake = sim.monsters.find((m) => m.campKind === 'dragon')!;
    drake.alive = false;
    drake.respawnTick = sim.tick;
    sim.step();
    expect(drake.isElder).toBe(true);

    const enemy = sim.getChampionBySlot(5);
    lee.elderBuffTicks = 300;
    enemy.hp = Math.round(enemy.maxHp * 0.25);
    (sim as any).applyDamage(lee.id, 'blue', enemy, Math.round(enemy.maxHp * 0.1), 'true', false, false, []);
    expect(enemy.alive).toBe(false);
  });

  it('supports clickable Thresh Lantern, Fountain Laser, Soft Separation, Damage Tracking, and Surrender', () => {
    const sim = makeSim();
    const thresh = sim.getChampionBySlot(9);
    const ally = sim.getChampionBySlot(5);
    thresh.x = 5400;
    thresh.y = 5000;
    ally.x = 5050;
    ally.y = 5000;
    sim.zones.push({
      id: 99123,
      kind: 'thresh_lantern',
      team: 'red',
      ownerId: thresh.id,
      x: 5060,
      y: 5000,
      radius: 155,
      damage: 140,
      expiresTick: sim.tick + 120
    });
    sim.queueCommand({ slot: 5, seq: 1, intent: 'take_lantern' });
    sim.step();
    expect(ally.activeDash).not.toBeNull();
    expect(ally.x).toBeGreaterThan(5050);
    expect(ally.x).toBeLessThan(5300);
    for (let i = 0; i < 8; i++) sim.step();
    expect(ally.activeDash).toBeNull();
    expect(Math.hypot(ally.x - thresh.x, ally.y - thresh.y)).toBeLessThan(120);
    expect(ally.shield).toBeGreaterThanOrEqual(140);

    // Soft champion separation
    const a = sim.getChampionBySlot(0);
    const b = sim.getChampionBySlot(1);
    a.x = 5000;
    a.y = 5000;
    b.x = 5010;
    b.y = 5000;
    (sim as any).separateChampions();
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(10);

    // Damage tracking
    const ez = sim.getChampionBySlot(3);
    const prevDmg = ez.damageDealtToChamps;
    (sim as any).applyDamage(ez.id, 'blue', ally, 120, 'true', false, false, []);
    expect(ez.damageDealtToChamps).toBeGreaterThan(prevDmg);

    // Fountain Laser kills enemy entering opposing fountain
    const redFt = getTeamFountain('red');
    ez.x = redFt.x + Math.min(FOUNTAIN_RADIUS - 40, 100);
    ez.y = redFt.y;
    sim.tick = 15;
    sim.step();
    expect(ez.alive).toBe(false);

    // Surrender ends match cleanly for single human team
    sim.queueCommand({ slot: 3, seq: 99, intent: 'surrender' });
    for (let i = 0; i < TICK_RATE; i++) {
      sim.step();
      if (sim.matchResult !== 'ongoing') break;
    }
    expect(sim.matchResult).toBe('red_win');
  });

  it('optimizes melee windup grace range, AS-scaled windup, Garen Q AA-reset, Homeguard, and minion facing', () => {
    const sim = makeSim();
    const garen = sim.getChampionBySlot(0);
    const enemy = sim.getChampionBySlot(5);
    garen.x = 5000;
    garen.y = 5000;
    garen.ranks = { q: 1, w: 1, e: 1, r: 0 };
    enemy.x = 5170; // within Garen 165 + enemy.radius 30 = 195
    enemy.y = 5000;

    // 1. Melee windup grace: enemy steps 45u further away mid-swing -> attack still lands cleanly!
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: enemy.id });
    sim.step();
    expect(garen.pendingAttack).not.toBeNull();
    const hpBefore = enemy.hp;
    enemy.x = 5230; // outside base reach (195) but inside +80u melee grace (275)
    for (let i = 0; i < 8; i++) sim.step();
    expect(enemy.hp).toBeLessThan(hpBefore);

    // 2. Garen Q resets auto-attack timer immediately
    expect(garen.nextAttackReadyTick).toBeGreaterThan(sim.tick);
    sim.queueCommand({ slot: 0, seq: 2, intent: 'cast_q' });
    sim.step();
    expect(garen.nextAttackReadyTick).toBeLessThanOrEqual(sim.tick);

    // 3. High AS shortens melee windup below base spec.attackWindupTicks (6)
    garen.items = ['berserkers', 'kraken_slayer', 'botrk', null, null, null];
    sim.refreshChampionStats(garen);
    enemy.x = 5100;
    (sim as any).startChampBasic(garen, enemy);
    expect(garen.pendingAttack!.releaseTick - garen.pendingAttack!.startTick).toBeLessThan(6);

    // 4. Fountain Homeguard activates in Fountain and clears on champion combat
    const ft = getTeamFountain('blue');
    garen.x = ft.x;
    garen.y = ft.y;
    sim.step();
    expect(garen.homeguardTicks).toBeGreaterThan(0);
    expect(sim.getTeamSnapshot('blue').champions.find((c) => c.slot === 0)?.homeguard).toBe(true);
    (sim as any).applyDamage(enemy.id, 'red', garen, 50, 'physical', false, false, []);
    expect(garen.homeguardTicks).toBe(0);

    // 5. Minion waves expose distinct melee & caster kinds with facing vectors
    sim.tick = WAVE_FIRST_TICK;
    sim.step();
    sim.step();
    const snap = sim.getTeamSnapshot('blue');
    const melee = snap.minions.find((m) => m.team === 'blue' && m.minionKind === 'melee');
    const caster = snap.minions.find((m) => m.team === 'blue' && m.minionKind === 'caster');
    expect(melee).toBeDefined();
    expect(caster).toBeDefined();
    expect(Math.hypot(melee!.facingX, melee!.facingY)).toBeCloseTo(1, 2);
  });
});
