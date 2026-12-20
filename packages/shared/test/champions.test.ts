import { describe, expect, it } from 'vitest';
import { createDefault5v5Slots, getTeamFountain, RiftSimulation } from '../src/index.js';

function makeSandbox() {
  const sim = new RiftSimulation({
    seed: 1,
    slots: createDefault5v5Slots('blue', 'garen', null),
    disableBots: true,
    disableWaves: true,
    disableJungle: true
  });
  return sim;
}

describe('All 5 real LoL champions kits & core MOBA systems', () => {
  it('Garen Q silences, W shields, E spins for damage, R executes true damage', () => {
    const sim = makeSandbox();
    const garen = sim.getChampionBySlot(0);
    const enemy = sim.getChampionBySlot(5);
    garen.x = 4000; garen.y = 4000;
    enemy.x = 4100; enemy.y = 4000;
    garen.level = 6; garen.skillPoints = 4;
    sim.queueCommand({ slot: 0, seq: 1, intent: 'level_up', ability: 'q' });
    sim.queueCommand({ slot: 0, seq: 2, intent: 'level_up', ability: 'w' });
    sim.queueCommand({ slot: 0, seq: 3, intent: 'level_up', ability: 'e' });
    sim.queueCommand({ slot: 0, seq: 4, intent: 'level_up', ability: 'r' });
    sim.step();

    // W shield
    sim.queueCommand({ slot: 0, seq: 5, intent: 'cast_w' });
    sim.step();
    expect(garen.shield).toBeGreaterThan(0);

    // Q empowered silence strike
    sim.queueCommand({ slot: 0, seq: 6, intent: 'cast_q' });
    sim.queueCommand({ slot: 0, seq: 7, intent: 'attack', targetId: enemy.id });
    for (let i = 0; i < 12; i++) sim.step();
    expect(enemy.cc.silenceTicks).toBeGreaterThan(0);

    // E spin
    const hpBeforeE = enemy.hp;
    sim.queueCommand({ slot: 0, seq: 8, intent: 'cast_e' });
    for (let i = 0; i < 35; i++) sim.step();
    expect(enemy.hp).toBeLessThan(hpBeforeE);

    // R true damage execute
    enemy.hp = 200;
    sim.queueCommand({ slot: 0, seq: 9, intent: 'cast_r', targetId: enemy.id });
    sim.step();
    expect(enemy.alive).toBe(false);
  });

  it('Lee Sin Q1 marks & Q2 dashes, E slows, R knocks enemy back', () => {
    const sim = makeSandbox();
    const lee = sim.getChampionBySlot(1);
    const enemy = sim.getChampionBySlot(5);
    lee.x = 4000; lee.y = 4000;
    enemy.x = 4250; enemy.y = 4000;
    lee.level = 6; lee.skillPoints = 4;
    sim.queueCommand({ slot: 1, seq: 1, intent: 'level_up', ability: 'q' });
    sim.queueCommand({ slot: 1, seq: 2, intent: 'level_up', ability: 'w' });
    sim.queueCommand({ slot: 1, seq: 3, intent: 'level_up', ability: 'e' });
    sim.queueCommand({ slot: 1, seq: 4, intent: 'level_up', ability: 'r' });
    sim.step();

    // Q1 -> hits & marks enemy -> Q2 dashes to enemy
    sim.queueCommand({ slot: 1, seq: 5, intent: 'cast_q', x: enemy.x, y: enemy.y });
    for (let i = 0; i < 12; i++) sim.step();
    expect(lee.leeQMarkTargetId).toBe(enemy.id);

    sim.queueCommand({ slot: 1, seq: 6, intent: 'cast_q' });
    for (let i = 0; i < 15; i++) sim.step();
    expect(Math.hypot(lee.x - enemy.x, lee.y - enemy.y)).toBeLessThan(80);

    // R kickback (displaces enemy significantly away from Lee Sin)
    const ex0 = enemy.x;
    sim.queueCommand({ slot: 1, seq: 7, intent: 'cast_r', targetId: enemy.id });
    for (let i = 0; i < 20; i++) sim.step();
    expect(Math.abs(enemy.x - ex0)).toBeGreaterThan(200);
  });

  it('Ahri E charms, Q boomerang damages, R dashes 3 times firing bolts', () => {
    const sim = makeSandbox();
    const ahri = sim.getChampionBySlot(2);
    const enemy = sim.getChampionBySlot(7);
    ahri.x = 4000; ahri.y = 4000;
    enemy.x = 4280; enemy.y = 4000;
    ahri.level = 6; ahri.skillPoints = 4;
    sim.queueCommand({ slot: 2, seq: 1, intent: 'level_up', ability: 'q' });
    sim.queueCommand({ slot: 2, seq: 2, intent: 'level_up', ability: 'w' });
    sim.queueCommand({ slot: 2, seq: 3, intent: 'level_up', ability: 'e' });
    sim.queueCommand({ slot: 2, seq: 4, intent: 'level_up', ability: 'r' });
    sim.step();

    sim.queueCommand({ slot: 2, seq: 5, intent: 'cast_e', x: enemy.x, y: enemy.y });
    for (let i = 0; i < 15; i++) sim.step();
    expect(enemy.cc.charmTicks).toBeGreaterThan(0);

    sim.queueCommand({ slot: 2, seq: 6, intent: 'cast_r', x: 4200, y: 3900 });
    sim.step();
    expect(ahri.ahriRCharges).toBe(2);
  });

  it('Ezreal W marks & Q reduces CDs, R fires global Trueshot Barrage', () => {
    const sim = makeSandbox();
    const ez = sim.getChampionBySlot(3);
    const enemy = sim.getChampionBySlot(8);
    ez.x = 4000; ez.y = 4000;
    enemy.x = 4350; enemy.y = 4000;
    ez.level = 6; ez.skillPoints = 4;
    sim.queueCommand({ slot: 3, seq: 1, intent: 'level_up', ability: 'q' });
    sim.queueCommand({ slot: 3, seq: 2, intent: 'level_up', ability: 'w' });
    sim.queueCommand({ slot: 3, seq: 3, intent: 'level_up', ability: 'e' });
    sim.queueCommand({ slot: 3, seq: 4, intent: 'level_up', ability: 'r' });
    sim.step();

    sim.queueCommand({ slot: 3, seq: 5, intent: 'cast_w', x: enemy.x, y: enemy.y });
    for (let i = 0; i < 15; i++) sim.step();
    expect(enemy.markedByEzrealWOwnerId).toBe(ez.id);

    sim.queueCommand({ slot: 3, seq: 6, intent: 'cast_q', x: enemy.x, y: enemy.y });
    for (let i = 0; i < 15; i++) sim.step();
    expect(enemy.markedByEzrealWOwnerId).toBeNull(); // detonated!
    expect(ez.ezrealPassiveStacks).toBeGreaterThan(0);

    const hpBeforeR = enemy.hp;
    sim.queueCommand({ slot: 3, seq: 7, intent: 'cast_r', x: enemy.x, y: enemy.y });
    for (let i = 0; i < 40; i++) sim.step();
    expect(enemy.hp).toBeLessThan(hpBeforeR);
  });

  it('Lux Q roots up to 2 enemies, E slows & detonates, R fires Final Spark beam', () => {
    const sim = makeSandbox();
    const lux = sim.getChampionBySlot(4);
    const e1 = sim.getChampionBySlot(5);
    const e2 = sim.getChampionBySlot(6);
    lux.x = 4000; lux.y = 4000;
    e1.x = 4250; e1.y = 4000;
    e2.x = 4400; e2.y = 4000;
    lux.level = 6; lux.skillPoints = 4;
    sim.queueCommand({ slot: 4, seq: 1, intent: 'level_up', ability: 'q' });
    sim.queueCommand({ slot: 4, seq: 2, intent: 'level_up', ability: 'w' });
    sim.queueCommand({ slot: 4, seq: 3, intent: 'level_up', ability: 'e' });
    sim.queueCommand({ slot: 4, seq: 4, intent: 'level_up', ability: 'r' });
    sim.step();

    sim.queueCommand({ slot: 4, seq: 5, intent: 'cast_q', x: 4600, y: 4000 });
    for (let i = 0; i < 20; i++) sim.step();
    expect(e1.cc.rootTicks).toBeGreaterThan(0);
    expect(e2.cc.rootTicks).toBeGreaterThan(0);

    const hpBeforeR = e1.hp;
    sim.queueCommand({ slot: 4, seq: 6, intent: 'cast_r', x: 4600, y: 4000 });
    for (let i = 0; i < 30; i++) sim.step();
    expect(e1.hp).toBeLessThan(hpBeforeR);
  });

  it('supports Shop buying in fountain, Ward placement, and Recall', () => {
    const sim = makeSandbox();
    const ch = sim.getChampionBySlot(0);
    const bf = getTeamFountain('blue');
    ch.x = bf.x; ch.y = bf.y;
    sim.queueCommand({ slot: 0, seq: 1, intent: 'buy_item', itemId: 'dorans_blade' });
    sim.step();
    expect(ch.items[0]).toBe('dorans_blade');
    expect(ch.gold).toBe(50);

    sim.queueCommand({ slot: 0, seq: 2, intent: 'ward', x: bf.x + 200, y: bf.y - 200 });
    sim.step();
    expect(sim.wards.length).toBe(1);

    ch.x = 4000; ch.y = 4000;
    sim.queueCommand({ slot: 0, seq: 3, intent: 'recall' });
    for (let i = 0; i < 200; i++) sim.step();
    expect(Math.hypot(ch.x - bf.x, ch.y - bf.y)).toBeLessThan(50);
  });
});
