import { describe, expect, it } from 'vitest';
import {
  BLUE_FOUNTAIN,
  computePurchasePlan,
  createDefault5v5Slots,
  ITEM_BY_ID,
  PASSIVE_GOLD_PER_SEC,
  RiftSimulation,
  TICK_RATE
} from '../src/index.js';

function makeSim() {
  return new RiftSimulation({
    seed: 101,
    slots: createDefault5v5Slots('blue', 'ezreal', 3),
    disableBots: true
  });
}

describe('Item Shop Overhaul (Phase A)', () => {
  it('auto-deducts recipe components and upgrades even at 6/6 full inventory', () => {
    const inv = ['bf_sword', 'pickaxe', 'long_sword', 'ruby_crystal', 'cloth_armor', 'dagger'];
    const plan = computePurchasePlan(inv, 'infinity_edge');
    expect(plan.ok).toBe(true);
    expect(plan.discount).toBe(ITEM_BY_ID.bf_sword!.cost + ITEM_BY_ID.pickaxe!.cost);
    expect(plan.cost).toBe(ITEM_BY_ID.infinity_edge!.cost - plan.discount);
    expect(plan.targetSlot).toBe(0);

    const sim = makeSim();
    const ez = sim.getChampionBySlot(3);
    ez.x = BLUE_FOUNTAIN.x;
    ez.y = BLUE_FOUNTAIN.y;
    ez.items = [...inv];
    ez.gold = plan.cost + 50;
    sim.queueCommand({ slot: 3, seq: 1, intent: 'buy_item', itemId: 'infinity_edge' });
    sim.step();

    expect(ez.items).toContain('infinity_edge');
    expect(ez.items).not.toContain('bf_sword');
    expect(ez.items).not.toContain('pickaxe');
    expect(ez.gold).toBe(50);
  });

  it('enforces Unique Legendary and Unique Boots (allows base -> tier-2 upgrade)', () => {
    const legPlan = computePurchasePlan(['infinity_edge', null, null, null, null, null], 'infinity_edge');
    expect(legPlan.ok).toBe(false);
    expect(legPlan.reason).toBe('Already owned');

    const dupBoots = computePurchasePlan(['boots', null, null, null, null, null], 'boots');
    expect(dupBoots.ok).toBe(false);

    const dupTier2 = computePurchasePlan(['berserkers', null, null, null, null, null], 'sorcerers');
    expect(dupTier2.ok).toBe(false);

    const upgrade = computePurchasePlan(['boots', null, null, null, null, null], 'berserkers');
    expect(upgrade.ok).toBe(true);
    expect(upgrade.discount).toBe(ITEM_BY_ID.boots!.cost);
    expect(upgrade.targetSlot).toBe(0);
  });

  it('supports Fountain Undo stack and clears it after leaving Fountain', () => {
    const sim = makeSim();
    const ez = sim.getChampionBySlot(3);
    ez.x = BLUE_FOUNTAIN.x;
    ez.y = BLUE_FOUNTAIN.y;
    ez.gold = 2000;
    sim.queueCommand({ slot: 3, seq: 1, intent: 'buy_item', itemId: 'bf_sword' });
    sim.step();
    expect(ez.items).toContain('bf_sword');
    expect(ez.gold).toBe(2000 - ITEM_BY_ID.bf_sword!.cost);
    expect(ez.shopUndoStack.length).toBeGreaterThan(0);

    sim.queueCommand({ slot: 3, seq: 2, intent: 'undo_shop' });
    sim.step();
    expect(ez.items).not.toContain('bf_sword');
    expect(ez.gold).toBe(2000);

    // Buy again, then leave fountain -> undo cleared
    sim.queueCommand({ slot: 3, seq: 3, intent: 'buy_item', itemId: 'bf_sword' });
    sim.step();
    ez.x = 5000;
    ez.y = 5000;
    sim.step();
    expect(ez.shopUndoStack.length).toBe(0);
    sim.queueCommand({ slot: 3, seq: 4, intent: 'undo_shop' });
    sim.step();
    expect(ez.items).toContain('bf_sword');
  });

  it('keeps passive income when undoing a sale and then the original purchase', () => {
    const sim = makeSim();
    const ez = sim.getChampionBySlot(3);
    const initial = ez.gold;
    sim.queueCommand({ slot: 3, seq: 1, intent: 'buy_item', itemId: 'long_sword' });
    sim.step();
    const afterPurchase = ez.gold;
    sim.queueCommand({ slot: 3, seq: 2, intent: 'sell_item', itemSlot: 0 });
    for (let i = 0; i < TICK_RATE; i++) sim.step();
    sim.queueCommand({ slot: 3, seq: 3, intent: 'undo_shop' });
    sim.step();
    expect(ez.items[0]).toBe('long_sword');
    expect(ez.gold).toBe(afterPurchase + PASSIVE_GOLD_PER_SEC);
    sim.queueCommand({ slot: 3, seq: 4, intent: 'undo_shop' });
    sim.step();
    expect(ez.items[0]).toBeNull();
    expect(ez.gold).toBe(initial + PASSIVE_GOLD_PER_SEC);
  });

  it('cannot refund a deployed Control Ward inside the shop zone', () => {
    const sim = makeSim();
    const ez = sim.getChampionBySlot(3);
    const initial = ez.gold;
    sim.queueCommand({ slot: 3, seq: 1, intent: 'buy_item', itemId: 'control_ward' });
    sim.step();
    sim.queueCommand({ slot: 3, seq: 2, intent: 'use_item', itemSlot: 0 });
    sim.step();
    sim.queueCommand({ slot: 3, seq: 3, intent: 'undo_shop' });
    sim.step();
    expect(sim.wards.some((w) => w.isControl && w.ownerId === ez.id)).toBe(true);
    expect(ez.items[0]).toBeNull();
    expect(ez.gold).toBe(initial - ITEM_BY_ID.control_ward!.cost);
  });

  it('blocks Flash, item use and move orders during stasis and restores control afterward', () => {
    const sim = makeSim();
    const ez = sim.getChampionBySlot(3);
    ez.spellD = 'flash';
    ez.items[0] = 'zhonyas';
    ez.items[1] = 'control_ward';
    const destination = { x: ez.x + 320, y: ez.y - 160 };
    sim.queueCommand({ slot: 3, seq: 1, intent: 'use_item', itemSlot: 0 });
    sim.step();
    sim.queueCommand({ slot: 3, seq: 2, intent: 'cast_d', ...destination });
    sim.queueCommand({ slot: 3, seq: 3, intent: 'use_item', itemSlot: 1 });
    sim.queueCommand({ slot: 3, seq: 4, intent: 'move', ...destination });
    sim.step();
    expect(ez.stasisTicks).toBeGreaterThan(0);
    expect(ez.cd.d).toBe(0);
    expect(ez.items[1]).toBe('control_ward');
    expect(ez.order).toBe('idle');
    for (let i = 0; i < 3 * TICK_RATE; i++) sim.step();
    sim.queueCommand({ slot: 3, seq: 5, intent: 'cast_d', ...destination });
    sim.step();
    expect(ez.cd.d).toBeGreaterThan(0);
  });

  it('activates Zhonya Stasis and Control Ward destroying enemy normal wards', () => {
    const sim = makeSim();
    const ez = sim.getChampionBySlot(3);
    ez.x = 5000;
    ez.y = 5000;
    ez.items = ['zhonyas', 'control_ward', null, null, null, null];

    // Place enemy normal ward nearby
    const red = sim.getChampionBySlot(8);
    red.x = 5050;
    red.y = 5000;
    sim.queueCommand({ slot: 8, seq: 1, intent: 'ward', x: 5050, y: 5000 });
    sim.step();
    expect(sim.wards.some((w) => w.team === 'red' && !w.isControl)).toBe(true);

    // Use Control Ward (slot 1)
    sim.queueCommand({ slot: 3, seq: 1, intent: 'use_item', itemSlot: 1, x: 5060, y: 5000 });
    sim.step();
    expect(sim.wards.some((w) => w.alive && w.team === 'blue' && w.isControl)).toBe(true);
    expect(sim.wards.some((w) => w.alive && w.team === 'red' && !w.isControl)).toBe(false);

    // Use Zhonya (slot 0) -> Stasis active & blocks incoming damage
    sim.queueCommand({ slot: 3, seq: 2, intent: 'use_item', itemSlot: 0 });
    sim.step();
    expect(ez.stasisTicks).toBeGreaterThan(0);
    expect(ez.zhonyaCdTicks).toBeGreaterThan(0);
    const hpBefore = ez.hp;
    // Direct lethal attack blocked during stasis
    red.x = 5100;
    red.y = 5000;
    sim.queueCommand({ slot: 8, seq: 2, intent: 'attack', targetId: ez.id });
    for (let i = 0; i < TICK_RATE; i++) sim.step();
    expect(ez.hp).toBe(hpBefore);
  });

  it('applies Rabadon +30% AP and revives with Guardian Angel', () => {
    const sim = makeSim();
    const ahri = sim.getChampionBySlot(2);
    ahri.items = ['rabadons', null, null, null, null, null];
    sim.refreshChampionStats(ahri);
    expect(ahri.stats.ap).toBe(Math.round((ITEM_BY_ID.rabadons!.stats.ap ?? 0) * 1.3));

    const ez = sim.getChampionBySlot(3);
    ez.items = ['guardian_angel', null, null, null, null, null];
    ez.hp = 10;
    ez.x = 5000;
    ez.y = 5000;
    const red = sim.getChampionBySlot(5); // Darius
    red.x = 5040;
    red.y = 5000;
    red.stats.ad = 400;
    sim.queueCommand({ slot: 5, seq: 1, intent: 'attack', targetId: ez.id });
    for (let i = 0; i < 150; i++) {
      sim.step();
      if (ez.gaReviveTick !== null && red.order !== 'idle') {
        red.order = 'idle';
        red.targetId = null;
        red.pendingAttack = null;
      }
      if (ez.gaCdTicks > 0 && ez.gaReviveTick === null && ez.alive) break;
    }
    expect(ez.gaCdTicks).toBeGreaterThan(0);
    expect(ez.alive).toBe(true);
    expect(ez.hp).toBeGreaterThan(0);
  });
});
