import type { ChampionId } from './constants.js';

export type ItemCategory = 'starter' | 'component' | 'boots' | 'ad' | 'ap' | 'tank';
export type ItemTier = 'starter' | 'consumable' | 'component' | 'boots' | 'legendary';

export interface ItemStats {
  hp?: number;
  mana?: number;
  ad?: number;
  ap?: number;
  armor?: number;
  mr?: number;
  attackSpeed?: number; // bonus ratio e.g. 0.35 = +35%
  moveSpeed?: number;
  abilityHaste?: number;
  critChance?: number; // 0..1
  lifeSteal?: number; // 0..1
  tenacity?: number; // 0..1 (multiplicative)
  armorPenPct?: number; // 0..1 (multiplicative)
  magicPenFlat?: number;
  magicPenPct?: number; // 0..1 (multiplicative)
}

export interface ItemSpec {
  readonly id: string;
  readonly name: string;
  readonly cost: number;
  readonly category: ItemCategory;
  readonly tier: ItemTier;
  readonly stats: ItemStats;
  readonly recipe?: readonly string[];
  readonly isBoots?: boolean;
  readonly consumableHeal?: number;
  readonly activeEffect?: 'zhonya' | 'control_ward' | 'locket';
  readonly passiveDesc?: string;
}

export const ITEMS: readonly ItemSpec[] = [
  // Starters & Consumables
  { id: 'dorans_blade', name: "Doran's Blade", cost: 450, category: 'starter', tier: 'starter', stats: { ad: 10, hp: 80, lifeSteal: 0.03 }, passiveDesc: '+3% Lifesteal' },
  { id: 'dorans_ring', name: "Doran's Ring", cost: 400, category: 'starter', tier: 'starter', stats: { ap: 18, hp: 90, mana: 100 }, passiveDesc: 'Bonus mana & AP' },
  { id: 'dorans_shield', name: "Doran's Shield", cost: 450, category: 'starter', tier: 'starter', stats: { hp: 110, armor: 8 }, passiveDesc: 'Tough lane sustain' },
  { id: 'jungle_blade', name: 'Gustwalker Hatchling', cost: 450, category: 'starter', tier: 'starter', stats: { ad: 12 }, passiveDesc: '+25% monster damage & +20% jungle XP' },
  { id: 'support_atlas', name: 'World Atlas', cost: 400, category: 'starter', tier: 'starter', stats: { hp: 60 }, passiveDesc: '+3g/s passive gold' },
  { id: 'health_potion', name: 'Health Potion', cost: 50, category: 'starter', tier: 'consumable', stats: {}, consumableHeal: 220, passiveDesc: 'Instant heal 220 HP' },
  { id: 'control_ward', name: 'Control Ward', cost: 75, category: 'starter', tier: 'consumable', stats: {}, activeEffect: 'control_ward', passiveDesc: 'Reveals wards & brush (use 1–6)' },

  // Core Components (automatically deducted when upgrading!)
  { id: 'long_sword', name: 'Long Sword', cost: 350, category: 'component', tier: 'component', stats: { ad: 10 } },
  { id: 'amp_tome', name: 'Amplifying Tome', cost: 400, category: 'component', tier: 'component', stats: { ap: 20 } },
  { id: 'ruby_crystal', name: 'Ruby Crystal', cost: 400, category: 'component', tier: 'component', stats: { hp: 150 } },
  { id: 'cloth_armor', name: 'Cloth Armor', cost: 300, category: 'component', tier: 'component', stats: { armor: 15 } },
  { id: 'null_mantle', name: 'Null-Magic Mantle', cost: 400, category: 'component', tier: 'component', stats: { mr: 20 } },
  { id: 'dagger', name: 'Dagger', cost: 250, category: 'component', tier: 'component', stats: { attackSpeed: 0.1 } },
  { id: 'pickaxe', name: 'Pickaxe', cost: 875, category: 'component', tier: 'component', stats: { ad: 25 } },
  { id: 'bf_sword', name: 'B.F. Sword', cost: 1300, category: 'component', tier: 'component', stats: { ad: 40 } },
  { id: 'large_rod', name: 'Needlessly Large Rod', cost: 1200, category: 'component', tier: 'component', stats: { ap: 65 } },
  { id: 'sheen', name: 'Sheen', cost: 900, category: 'component', tier: 'component', stats: { abilityHaste: 10, ad: 12 }, passiveDesc: 'Spellblade: +100% base AD after cast' },
  { id: 'warhammer', name: "Caulfield's Warhammer", cost: 1050, category: 'component', tier: 'component', stats: { ad: 20, abilityHaste: 10 }, recipe: ['long_sword'] },
  { id: 'lost_chapter', name: 'Lost Chapter', cost: 1200, category: 'component', tier: 'component', stats: { ap: 40, mana: 300, abilityHaste: 10 }, recipe: ['amp_tome'] },

  // Boots (unique: max 1 pair)
  { id: 'boots', name: 'Boots of Speed', cost: 300, category: 'boots', tier: 'boots', isBoots: true, stats: { moveSpeed: 25 } },
  { id: 'berserkers', name: "Berserker's Greaves", cost: 1100, category: 'boots', tier: 'boots', isBoots: true, recipe: ['boots', 'dagger'], stats: { moveSpeed: 45, attackSpeed: 0.35 } },
  { id: 'sorcerers', name: "Sorcerer's Shoes", cost: 1100, category: 'boots', tier: 'boots', isBoots: true, recipe: ['boots'], stats: { moveSpeed: 45, ap: 25, magicPenFlat: 15 }, passiveDesc: '+15 Magic Pen' },
  { id: 'steelcaps', name: 'Plated Steelcaps', cost: 1100, category: 'boots', tier: 'boots', isBoots: true, recipe: ['boots', 'cloth_armor'], stats: { moveSpeed: 45, armor: 28 } },
  { id: 'mercs', name: "Mercury's Treads", cost: 1100, category: 'boots', tier: 'boots', isBoots: true, recipe: ['boots', 'null_mantle'], stats: { moveSpeed: 45, mr: 25, tenacity: 0.3 }, passiveDesc: '+30% Tenacity' },
  { id: 'ionian', name: 'Ionian Boots', cost: 900, category: 'boots', tier: 'boots', isBoots: true, recipe: ['boots'], stats: { moveSpeed: 45, abilityHaste: 20 } },

  // AD / Fighter / Marksman Legendaries
  { id: 'trinity_force', name: 'Trinity Force', cost: 3000, category: 'ad', tier: 'legendary', recipe: ['sheen', 'warhammer'], stats: { ad: 45, hp: 300, attackSpeed: 0.3, abilityHaste: 20, moveSpeed: 12 }, passiveDesc: 'Spellblade: +180% base AD & MS on hit' },
  { id: 'black_cleaver', name: 'Black Cleaver', cost: 2800, category: 'ad', tier: 'legendary', recipe: ['warhammer', 'ruby_crystal'], stats: { ad: 50, hp: 400, abilityHaste: 20 }, passiveDesc: 'Physical hits shred up to 25% Armor' },
  { id: 'infinity_edge', name: 'Infinity Edge', cost: 3200, category: 'ad', tier: 'legendary', recipe: ['bf_sword', 'pickaxe'], stats: { ad: 75, critChance: 0.25 }, passiveDesc: 'Crits deal 210% damage' },
  { id: 'lord_dominiks', name: "Lord Dominik's Regards", cost: 3000, category: 'ad', tier: 'legendary', recipe: ['pickaxe', 'long_sword'], stats: { ad: 40, critChance: 0.25, armorPenPct: 0.35 }, passiveDesc: '+35% Armor Pen' },
  { id: 'kraken_slayer', name: 'Kraken Slayer', cost: 2900, category: 'ad', tier: 'legendary', recipe: ['pickaxe', 'dagger'], stats: { ad: 50, attackSpeed: 0.4, critChance: 0.2 }, passiveDesc: 'Every 3rd hit deals bonus physical dmg' },
  { id: 'essence_reaver', name: 'Essence Reaver', cost: 2700, category: 'ad', tier: 'legendary', recipe: ['bf_sword', 'warhammer'], stats: { ad: 60, mana: 250, abilityHaste: 20, critChance: 0.2 }, passiveDesc: 'Spellblade: +130% base AD & +40 mana' },
  { id: 'rapid_firecannon', name: 'Rapid Firecannon', cost: 2600, category: 'ad', tier: 'legendary', recipe: ['dagger', 'dagger'], stats: { attackSpeed: 0.35, critChance: 0.25, moveSpeed: 20 }, passiveDesc: 'Energized: +135 range & +60 magic dmg' },
  { id: 'deaths_dance', name: "Death's Dance", cost: 3000, category: 'ad', tier: 'legendary', recipe: ['warhammer', 'cloth_armor'], stats: { ad: 60, armor: 45, abilityHaste: 15, lifeSteal: 0.08 }, passiveDesc: 'Stores 25% dmg as bleed; heals on kill' },
  { id: 'botrk', name: 'Blade of the Ruined King', cost: 3100, category: 'ad', tier: 'legendary', recipe: ['pickaxe', 'dagger'], stats: { ad: 40, attackSpeed: 0.3, lifeSteal: 0.1 }, passiveDesc: 'On-hit +6% target current HP' },
  { id: 'guardian_angel', name: 'Guardian Angel', cost: 3000, category: 'ad', tier: 'legendary', recipe: ['bf_sword', 'cloth_armor'], stats: { ad: 50, armor: 45 }, passiveDesc: 'Revive at 50% HP (240s CD)' },

  // AP / Mage / Support Legendaries
  { id: 'ludens', name: "Luden's Companion", cost: 2800, category: 'ap', tier: 'legendary', recipe: ['lost_chapter', 'amp_tome'], stats: { ap: 90, mana: 450, abilityHaste: 20 }, passiveDesc: 'Spells splash bonus magic dmg (8s CD)' },
  { id: 'rabadons', name: "Rabadon's Deathcap", cost: 3400, category: 'ap', tier: 'legendary', recipe: ['large_rod', 'large_rod'], stats: { ap: 120 }, passiveDesc: '+30% Total AP' },
  { id: 'void_staff', name: 'Void Staff', cost: 2800, category: 'ap', tier: 'legendary', recipe: ['amp_tome', 'amp_tome'], stats: { ap: 85, magicPenPct: 0.4 }, passiveDesc: '+40% Magic Pen' },
  { id: 'zhonyas', name: "Zhonya's Hourglass", cost: 3000, category: 'ap', tier: 'legendary', recipe: ['large_rod', 'cloth_armor'], activeEffect: 'zhonya', stats: { ap: 100, armor: 45 }, passiveDesc: 'Active (1–6): 2.5s Stasis (90s CD)' },
  { id: 'banshees', name: "Banshee's Veil", cost: 2900, category: 'ap', tier: 'legendary', recipe: ['large_rod', 'null_mantle'], stats: { ap: 100, mr: 50 }, passiveDesc: 'Spell Shield blocks 1 ability (35s CD)' },
  { id: 'liandrys', name: "Liandry's Torment", cost: 2900, category: 'ap', tier: 'legendary', recipe: ['amp_tome', 'ruby_crystal'], stats: { ap: 85, hp: 300, abilityHaste: 15 }, passiveDesc: 'Spells burn 2% target Max HP/s (3s)' },
  { id: 'rylais', name: "Rylai's Scepter", cost: 2500, category: 'ap', tier: 'legendary', recipe: ['amp_tome', 'ruby_crystal'], stats: { ap: 75, hp: 380 }, passiveDesc: 'Spells slow enemies by 30% (1s)' },

  // Tank / Support Legendaries
  { id: 'sunfire', name: 'Sunfire Aegis', cost: 2600, category: 'tank', tier: 'legendary', recipe: ['ruby_crystal', 'cloth_armor'], stats: { hp: 480, armor: 50, abilityHaste: 10 }, passiveDesc: 'Burns nearby enemies in combat' },
  { id: 'thornmail', name: 'Thornmail', cost: 2600, category: 'tank', tier: 'legendary', recipe: ['ruby_crystal', 'cloth_armor'], stats: { hp: 350, armor: 75 }, passiveDesc: 'Reflects dmg & applies Grievous Wounds' },
  { id: 'spirit_visage', name: 'Spirit Visage', cost: 2700, category: 'tank', tier: 'legendary', recipe: ['ruby_crystal', 'null_mantle'], stats: { hp: 450, mr: 60, abilityHaste: 12 }, passiveDesc: '+25% healing & shield power' },
  { id: 'warmogs', name: "Warmog's Armor", cost: 2900, category: 'tank', tier: 'legendary', recipe: ['ruby_crystal', 'ruby_crystal'], stats: { hp: 850, abilityHaste: 12, moveSpeed: 10 }, passiveDesc: 'Regen 5% Max HP/s out of combat' },
  { id: 'locket', name: 'Locket of the Iron Solari', cost: 2200, category: 'tank', tier: 'legendary', recipe: ['ruby_crystal', 'cloth_armor', 'null_mantle'], activeEffect: 'locket', stats: { hp: 250, armor: 30, mr: 30, abilityHaste: 15 }, passiveDesc: 'Active (1–6): Team AoE Shield (90s CD)' }
];

export const ITEM_BY_ID: Readonly<Record<string, ItemSpec>> = Object.fromEntries(
  ITEMS.map((item) => [item.id, item])
);

export const RECOMMENDED_ITEMS: Readonly<Record<ChampionId, readonly string[]>> = {
  garen: ['dorans_shield', 'steelcaps', 'trinity_force', 'black_cleaver', 'sunfire', 'spirit_visage'],
  darius: ['dorans_blade', 'mercs', 'trinity_force', 'black_cleaver', 'deaths_dance', 'spirit_visage'],
  lee_sin: ['jungle_blade', 'ionian', 'black_cleaver', 'deaths_dance', 'guardian_angel', 'spirit_visage'],
  master_yi: ['jungle_blade', 'berserkers', 'botrk', 'kraken_slayer', 'infinity_edge', 'guardian_angel'],
  ahri: ['dorans_ring', 'sorcerers', 'ludens', 'zhonyas', 'rabadons', 'void_staff'],
  yasuo: ['dorans_blade', 'berserkers', 'botrk', 'infinity_edge', 'guardian_angel', 'deaths_dance'],
  ezreal: ['dorans_blade', 'ionian', 'trinity_force', 'essence_reaver', 'lord_dominiks', 'guardian_angel'],
  jinx: ['dorans_blade', 'berserkers', 'kraken_slayer', 'rapid_firecannon', 'infinity_edge', 'lord_dominiks'],
  lux: ['support_atlas', 'sorcerers', 'ludens', 'zhonyas', 'rabadons', 'void_staff'],
  thresh: ['support_atlas', 'mercs', 'locket', 'thornmail', 'spirit_visage', 'warmogs']
};

export interface PurchasePlan {
  ok: boolean;
  reason?: string;
  cost: number;
  discount: number;
  consumedSlots: number[];
  targetSlot: number;
}

/**
 * Compute exact shop purchase plan with:
 * - Recipe component deduction (supports upgrading even at 6/6 full slots!)
 * - Unique Legendary enforcement
 * - Unique Boots enforcement (1 pair max)
 */
export function computePurchasePlan(
  inventory: readonly (string | null)[],
  itemId: string
): PurchasePlan {
  const spec = ITEM_BY_ID[itemId];
  if (!spec) {
    return { ok: false, reason: 'Unknown item', cost: 0, discount: 0, consumedSlots: [], targetSlot: -1 };
  }

  // Unique Legendary check
  if (spec.tier === 'legendary' && inventory.includes(itemId)) {
    return { ok: false, reason: 'Already owned', cost: spec.cost, discount: 0, consumedSlots: [], targetSlot: -1 };
  }

  // Unique Boots check (allow upgrading base boots -> tier-2 boots)
  if (spec.isBoots) {
    const ownedBoots = inventory.filter((id) => id && ITEM_BY_ID[id]?.isBoots);
    if (itemId === 'boots' && ownedBoots.length > 0) {
      return { ok: false, reason: 'Already own boots', cost: spec.cost, discount: 0, consumedSlots: [], targetSlot: -1 };
    }
    if (itemId !== 'boots' && ownedBoots.some((id) => id !== 'boots')) {
      return { ok: false, reason: 'Already own upgraded boots', cost: spec.cost, discount: 0, consumedSlots: [], targetSlot: -1 };
    }
  }

  // Match owned recipe components greedily (direct components + sub-components)
  const consumedSlots: number[] = [];
  const used = new Set<number>();
  let discount = 0;

  const consumeComponent = (compId: string) => {
    const idx = inventory.findIndex((id, i) => !used.has(i) && id === compId);
    if (idx !== -1) {
      used.add(idx);
      consumedSlots.push(idx);
      discount += ITEM_BY_ID[compId]?.cost ?? 0;
      return true;
    }
    const compSpec = ITEM_BY_ID[compId];
    if (compSpec?.recipe) {
      for (const sub of compSpec.recipe) consumeComponent(sub);
    }
    return false;
  };

  if (spec.recipe) {
    for (const compId of spec.recipe) {
      consumeComponent(compId);
    }
  }

  const finalCost = Math.max(0, spec.cost - discount);

  // Instant Health Potion doesn't require an inventory slot
  if (spec.consumableHeal) {
    return { ok: true, cost: finalCost, discount: 0, consumedSlots: [], targetSlot: -1 };
  }

  // If upgrading from components, reuse the first consumed slot (works at 6/6 full inventory!)
  const targetSlot = consumedSlots.length > 0 ? consumedSlots[0]! : inventory.indexOf(null);
  if (targetSlot === -1) {
    return { ok: false, reason: 'Inventory full', cost: finalCost, discount, consumedSlots: [], targetSlot: -1 };
  }

  return { ok: true, cost: finalCost, discount, consumedSlots, targetSlot };
}
