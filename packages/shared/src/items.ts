import type { ChampionId } from './constants.js';

export type ItemCategory = 'starter' | 'boots' | 'ad' | 'ap' | 'tank';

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
  readonly stats: ItemStats;
  readonly consumableHeal?: number;
  readonly passiveDesc?: string;
}

export const ITEMS: readonly ItemSpec[] = [
  // Starters
  { id: 'dorans_blade', name: "Doran's Blade", cost: 450, category: 'starter', stats: { ad: 10, hp: 80, lifeSteal: 0.03 }, passiveDesc: '+3% Lifesteal' },
  { id: 'dorans_ring', name: "Doran's Ring", cost: 400, category: 'starter', stats: { ap: 18, hp: 90, mana: 100 }, passiveDesc: 'Bonus mana & AP' },
  { id: 'dorans_shield', name: "Doran's Shield", cost: 450, category: 'starter', stats: { hp: 110, armor: 8 }, passiveDesc: 'Tough lane sustain' },
  { id: 'health_potion', name: 'Health Potion', cost: 50, category: 'starter', stats: {}, consumableHeal: 220, passiveDesc: 'Instant heal 220 HP' },

  // Boots
  { id: 'boots', name: 'Boots of Speed', cost: 300, category: 'boots', stats: { moveSpeed: 25 } },
  { id: 'berserkers', name: "Berserker's Greaves", cost: 1100, category: 'boots', stats: { moveSpeed: 45, attackSpeed: 0.35 } },
  { id: 'sorcerers', name: "Sorcerer's Shoes", cost: 1100, category: 'boots', stats: { moveSpeed: 45, ap: 25, magicPenFlat: 15 }, passiveDesc: '+15 Magic Pen' },
  { id: 'steelcaps', name: 'Plated Steelcaps', cost: 1100, category: 'boots', stats: { moveSpeed: 45, armor: 28 } },
  { id: 'mercs', name: "Mercury's Treads", cost: 1100, category: 'boots', stats: { moveSpeed: 45, mr: 25, tenacity: 0.3 }, passiveDesc: '+30% Tenacity' },
  { id: 'ionian', name: 'Ionian Boots', cost: 900, category: 'boots', stats: { moveSpeed: 45, abilityHaste: 20 } },

  // AD / Fighter / Marksman
  { id: 'trinity_force', name: 'Trinity Force', cost: 3000, category: 'ad', stats: { ad: 45, hp: 300, attackSpeed: 0.3, abilityHaste: 20, moveSpeed: 12 } },
  { id: 'black_cleaver', name: 'Black Cleaver', cost: 2800, category: 'ad', stats: { ad: 50, hp: 400, abilityHaste: 20 }, passiveDesc: 'Physical hits shred up to 25% Armor' },
  { id: 'infinity_edge', name: 'Infinity Edge', cost: 3200, category: 'ad', stats: { ad: 75, critChance: 0.25 }, passiveDesc: 'Crits deal 210% damage' },
  { id: 'lord_dominiks', name: "Lord Dominik's Regards", cost: 3000, category: 'ad', stats: { ad: 40, critChance: 0.25, armorPenPct: 0.35 }, passiveDesc: '+35% Armor Pen' },
  { id: 'kraken_slayer', name: 'Kraken Slayer', cost: 2900, category: 'ad', stats: { ad: 50, attackSpeed: 0.4, critChance: 0.2 } },
  { id: 'essence_reaver', name: 'Essence Reaver', cost: 2700, category: 'ad', stats: { ad: 60, mana: 250, abilityHaste: 20, critChance: 0.2 } },
  { id: 'rapid_firecannon', name: 'Rapid Firecannon', cost: 2600, category: 'ad', stats: { attackSpeed: 0.35, critChance: 0.25, moveSpeed: 20 } },
  { id: 'deaths_dance', name: "Death's Dance", cost: 3000, category: 'ad', stats: { ad: 60, armor: 45, abilityHaste: 15, lifeSteal: 0.08 } },

  // AP / Mage / Support
  { id: 'ludens', name: "Luden's Companion", cost: 2800, category: 'ap', stats: { ap: 90, mana: 450, abilityHaste: 20 } },
  { id: 'rabadons', name: "Rabadon's Deathcap", cost: 3400, category: 'ap', stats: { ap: 145 }, passiveDesc: 'Massive AP spike' },
  { id: 'void_staff', name: 'Void Staff', cost: 2800, category: 'ap', stats: { ap: 85, magicPenPct: 0.4 }, passiveDesc: '+40% Magic Pen' },
  { id: 'liandrys', name: "Liandry's Torment", cost: 2900, category: 'ap', stats: { ap: 85, hp: 300, abilityHaste: 15 } },
  { id: 'rylais', name: "Rylai's Scepter", cost: 2500, category: 'ap', stats: { ap: 75, hp: 380 } },

  // Tank
  { id: 'sunfire', name: 'Sunfire Aegis', cost: 2600, category: 'tank', stats: { hp: 480, armor: 50, abilityHaste: 10 } },
  { id: 'thornmail', name: 'Thornmail', cost: 2600, category: 'tank', stats: { hp: 350, armor: 75 } },
  { id: 'spirit_visage', name: 'Spirit Visage', cost: 2700, category: 'tank', stats: { hp: 450, mr: 60, abilityHaste: 12 } },
  { id: 'warmogs', name: "Warmog's Armor", cost: 2900, category: 'tank', stats: { hp: 850, abilityHaste: 12, moveSpeed: 10 } }
];

export const ITEM_BY_ID: Readonly<Record<string, ItemSpec>> = Object.fromEntries(
  ITEMS.map((item) => [item.id, item])
);

export const RECOMMENDED_ITEMS: Readonly<Record<ChampionId, readonly string[]>> = {
  garen: ['dorans_shield', 'steelcaps', 'trinity_force', 'black_cleaver', 'sunfire', 'spirit_visage'],
  lee_sin: ['dorans_blade', 'ionian', 'black_cleaver', 'deaths_dance', 'spirit_visage', 'warmogs'],
  ahri: ['dorans_ring', 'sorcerers', 'ludens', 'rabadons', 'liandrys', 'rylais'],
  ezreal: ['dorans_blade', 'ionian', 'trinity_force', 'essence_reaver', 'kraken_slayer', 'infinity_edge'],
  lux: ['dorans_ring', 'sorcerers', 'ludens', 'liandrys', 'rabadons', 'rylais']
};
