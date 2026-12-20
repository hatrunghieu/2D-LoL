import { describe, expect, it } from 'vitest';
import {
  CHAMPION_SPECS, LANE_WAYPOINTS, RIFT_BUSHES, RiftSimulation, TICK_RATE, WAVE_FIRST_TICK
} from '../src/index.js';

function arena() {
  return new RiftSimulation({ seed: 2026, disableBots: true, disableJungle: true });
}

describe('Lane combat', () => {
  it('measures attack periods from windup start and cancels unreleased hits on movement', () => {
    const sim = arena();
    const hero = sim.getChampionBySlot(0);
    const enemy = sim.getChampionBySlot(5);
    Object.assign(hero, { x: 4000, y: 4000 });
    Object.assign(enemy, { x: 4100, y: 4000 });
    const period = Math.round(TICK_RATE / hero.stats.attackSpeed);
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: enemy.id });
    sim.step();
    expect(hero.pendingAttack?.releaseTick).toBe(CHAMPION_SPECS[hero.champion].attackWindupTicks);
    sim.queueCommand({ slot: 0, seq: 2, intent: 'move', x: 4030, y: 4030 });
    sim.step();
    expect(hero.pendingAttack).toBeNull();
    expect(enemy.hp).toBe(enemy.maxHp);
    sim.queueCommand({ slot: 0, seq: 3, intent: 'attack', targetId: enemy.id });
    const nextStart = sim.tick + period;
    while (sim.tick < nextStart) sim.step();
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
    expect(hero.nextAttackReadyTick).toBe(nextStart);
    sim.step();
    expect(hero.pendingAttack?.startTick).toBe(nextStart);
  });

  it('loses an attack target entering brush and reacquires it with allied vision', () => {
    const sim = arena();
    const hero = sim.getChampionBySlot(0);
    const enemy = sim.getChampionBySlot(5);
    const { x2, y1, y2 } = RIFT_BUSHES[0]!.rect;
    const y = (y1 + y2) / 2;
    Object.assign(hero, { x: x2 + 85, y });
    Object.assign(enemy, { x: x2 + 15, y });
    sim.queueCommand({ slot: 0, seq: 1, intent: 'attack', targetId: enemy.id });
    sim.step();
    expect(hero.pendingAttack).not.toBeNull();
    enemy.x = x2 - 15;
    for (let i = 0; i < 20; i++) sim.step();
    expect(enemy.hp).toBe(enemy.maxHp);
    expect(hero.targetId).toBeNull();
    sim.queueCommand({ slot: 0, seq: 2, intent: 'attack_move', x: x2 + 55, y });
    sim.step();
    expect(hero.pendingAttack).toBeNull();
    sim.queueCommand({ slot: 0, seq: 3, intent: 'ward', x: enemy.x, y });
    sim.queueCommand({ slot: 0, seq: 4, intent: 'attack', targetId: enemy.id });
    sim.step();
    expect(hero.pendingAttack?.targetId).toBe(enemy.id);
  });

  it('continues from the last side lane waypoint to an exposed enemy base', () => {
    const sim = arena();
    sim.tick = WAVE_FIRST_TICK;
    sim.step();
    const minion = sim.minions.find(m => m.team === 'blue' && m.lane === 'top')!;
    sim.minions = [minion];
    const path = LANE_WAYPOINTS.top;
    Object.assign(minion, path[path.length - 1], { waypointIndex: path.length - 1 });
    const core = sim.structures.find(s => s.team === 'red' && s.structureKind === 'nexus')!;
    sim.structures = [core];
    core.invulnerable = false;
    for (const enemy of sim.champions) if (enemy.team === 'red') Object.assign(enemy, { x: 4000, y: 4000 });
    for (let i = 0; i < 180; i++) sim.step();
    expect(core.hp).toBeLessThan(core.maxHp);
  });

  it('keeps a concealed cast and its attached area effect out of the enemy snapshot', () => {
    const sim = arena();
    const caster = sim.getChampionBySlot(5);
    const { rect } = RIFT_BUSHES[0]!;
    caster.x = (rect.x1 + rect.x2) / 2;
    caster.y = (rect.y1 + rect.y2) / 2;
    sim.queueCommand({ slot: 5, seq: 1, intent: 'level_up', ability: 'q' });
    sim.queueCommand({ slot: 5, seq: 2, intent: 'cast_q' });
    sim.step();
    const allies = sim.getTeamSnapshot('red');
    const enemies = sim.getTeamSnapshot('blue');
    expect(allies.events.some(e => e.type === 'cast')).toBe(true);
    expect(allies.zones.length).toBe(1);
    expect(enemies.events.some(e => e.type === 'cast')).toBe(false);
    expect(enemies.zones).toHaveLength(0);
  });
});
