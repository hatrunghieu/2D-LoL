import type { ChampionId, SummonerSpellId } from './constants.js';
import type { AbilityKey } from './types.js';

export interface AbilityTooltip {
  readonly key: AbilityKey;
  readonly name: string;
  readonly short: string;
  readonly range: number;
  readonly cooldowns: readonly number[]; // seconds per rank
  readonly costs: readonly number[];
}

export interface ChampionSpec {
  readonly id: ChampionId;
  readonly name: string;
  readonly title: string;
  readonly roleLabel: string;
  readonly color: string;
  readonly accent: string;
  readonly resourceType: 'none' | 'mana' | 'energy';
  readonly defaultD: SummonerSpellId;
  readonly defaultF: SummonerSpellId;
  readonly baseHp: number;
  readonly hpPerLevel: number;
  readonly baseResource: number;
  readonly resourcePerLevel: number;
  readonly baseAd: number;
  readonly adPerLevel: number;
  readonly baseArmor: number;
  readonly armorPerLevel: number;
  readonly baseMr: number;
  readonly mrPerLevel: number;
  readonly baseAs: number;
  readonly asPerLevel: number;
  readonly moveSpeed: number;
  readonly attackRange: number;
  readonly ranged: boolean;
  readonly attackWindupTicks: number;
  readonly boltSpeed: number;
  readonly passiveName: string;
  readonly passiveShort: string;
  readonly abilities: Record<AbilityKey, AbilityTooltip>;
}

export const CHAMPION_SPECS: Readonly<Record<ChampionId, ChampionSpec>> = {
  garen: {
    id: 'garen',
    name: 'Garen',
    title: 'The Might of Demacia',
    roleLabel: 'TOP',
    color: '#3f76c7',
    accent: '#e8c468',
    resourceType: 'none',
    defaultD: 'flash',
    defaultF: 'ignite',
    baseHp: 690,
    hpPerLevel: 98,
    baseResource: 0,
    resourcePerLevel: 0,
    baseAd: 69,
    adPerLevel: 4.5,
    baseArmor: 38,
    armorPerLevel: 4.2,
    baseMr: 32,
    mrPerLevel: 1.5,
    baseAs: 0.72,
    asPerLevel: 0.036,
    moveSpeed: 345,
    attackRange: 140,
    ranged: false,
    attackWindupTicks: 6,
    boltSpeed: 0,
    passiveName: 'Perseverance',
    passiveShort: 'Regens 3% max HP/s after 6s out of champ/epic combat.',
    abilities: {
      q: { key: 'q', name: 'Decisive Strike', short: 'Cleanse slows, +35% MS, empowered Silence strike.', range: 160, cooldowns: [8, 8, 8, 8, 8], costs: [0, 0, 0, 0, 0] },
      w: { key: 'w', name: 'Courage', short: 'Shield + 30% damage reduction for 2.5s.', range: 0, cooldowns: [18, 16.5, 15, 13.5, 12], costs: [0, 0, 0, 0, 0] },
      e: { key: 'e', name: 'Judgment', short: '3s sword spin dealing physical damage + armor shred.', range: 210, cooldowns: [9, 9, 9, 9, 9], costs: [0, 0, 0, 0, 0] },
      r: { key: 'r', name: 'Demacian Justice', short: 'True damage execute scaling with missing HP.', range: 400, cooldowns: [90, 75, 60], costs: [0, 0, 0] }
    }
  },
  lee_sin: {
    id: 'lee_sin',
    name: 'Lee Sin',
    title: 'The Blind Monk',
    roleLabel: 'JUNGLE',
    color: '#c94c38',
    accent: '#f0b85e',
    resourceType: 'energy',
    defaultD: 'flash',
    defaultF: 'smite',
    baseHp: 645,
    hpPerLevel: 102,
    baseResource: 200,
    resourcePerLevel: 0,
    baseAd: 66,
    adPerLevel: 3.7,
    baseArmor: 36,
    armorPerLevel: 4.5,
    baseMr: 32,
    mrPerLevel: 2.0,
    baseAs: 0.78,
    asPerLevel: 0.032,
    moveSpeed: 350,
    attackRange: 135,
    ranged: false,
    attackWindupTicks: 5,
    boltSpeed: 0,
    passiveName: 'Flurry',
    passiveShort: 'After casting, next 2 attacks gain +40% AS & restore 20 Energy.',
    abilities: {
      q: { key: 'q', name: 'Sonic Wave / Strike', short: 'Skillshot mark; recast Q to dash & deal missing-HP dmg.', range: 850, cooldowns: [9, 8.2, 7.4, 6.6, 5.8], costs: [50, 50, 50, 50, 50] },
      w: { key: 'w', name: 'Safeguard', short: 'Dash to ally/ward/self for shield + 15% omnivamp.', range: 550, cooldowns: [12, 11.5, 11, 10.5, 10], costs: [50, 50, 50, 50, 50] },
      e: { key: 'e', name: 'Tempest', short: 'AoE slam revealing bushes + 35% slow.', range: 275, cooldowns: [9, 9, 9, 9, 9], costs: [50, 50, 50, 50, 50] },
      r: { key: 'r', name: "Dragon's Rage", short: 'Kick enemy back 650u, knocking up enemies hit.', range: 325, cooldowns: [80, 65, 50], costs: [0, 0, 0] }
    }
  },
  ahri: {
    id: 'ahri',
    name: 'Ahri',
    title: 'The Nine-Tailed Fox',
    roleLabel: 'MID',
    color: '#c94c8e',
    accent: '#9cf2ff',
    resourceType: 'mana',
    defaultD: 'flash',
    defaultF: 'ignite',
    baseHp: 590,
    hpPerLevel: 96,
    baseResource: 420,
    resourcePerLevel: 25,
    baseAd: 53,
    adPerLevel: 3.0,
    baseArmor: 24,
    armorPerLevel: 4.2,
    baseMr: 30,
    mrPerLevel: 1.3,
    baseAs: 0.72,
    asPerLevel: 0.024,
    moveSpeed: 335,
    attackRange: 490,
    ranged: true,
    attackWindupTicks: 5,
    boltSpeed: 1200,
    passiveName: 'Essence Theft',
    passiveShort: 'Every 6 minion kills or champ takedowns heal Ahri.',
    abilities: {
      q: { key: 'q', name: 'Orb of Deception', short: 'Boomerang orb: Magic out, True damage returning.', range: 780, cooldowns: [7, 7, 7, 7, 7], costs: [55, 65, 75, 85, 95] },
      w: { key: 'w', name: 'Fox-Fire', short: '+35% MS burst + 3 auto-targeting flame bolts.', range: 520, cooldowns: [8, 7, 6, 5, 4], costs: [30, 30, 30, 30, 30] },
      e: { key: 'e', name: 'Charm', short: 'Skillshot forcing target to walk toward Ahri.', range: 820, cooldowns: [12, 11.5, 11, 10.5, 10], costs: [60, 60, 60, 60, 60] },
      r: { key: 'r', name: 'Spirit Rush', short: '3 wall-hopping dashes firing 3 homing bolts each.', range: 450, cooldowns: [95, 80, 65], costs: [100, 100, 100] }
    }
  },
  ezreal: {
    id: 'ezreal',
    name: 'Ezreal',
    title: 'The Prodigal Explorer',
    roleLabel: 'ADC',
    color: '#d9a436',
    accent: '#7fe8ff',
    resourceType: 'mana',
    defaultD: 'flash',
    defaultF: 'ignite',
    baseHp: 600,
    hpPerLevel: 98,
    baseResource: 390,
    resourcePerLevel: 65,
    baseAd: 62,
    adPerLevel: 3.1,
    baseArmor: 26,
    armorPerLevel: 4.4,
    baseMr: 30,
    mrPerLevel: 1.3,
    baseAs: 0.78,
    asPerLevel: 0.032,
    moveSpeed: 335,
    attackRange: 510,
    ranged: true,
    attackWindupTicks: 5,
    boltSpeed: 1350,
    passiveName: 'Rising Spell Force',
    passiveShort: 'Landing spells stacks +10% AS (max 5).',
    abilities: {
      q: { key: 'q', name: 'Mystic Shot', short: 'Fast bolt reducing all CDs by 1.5s on hit.', range: 920, cooldowns: [5.5, 5.2, 4.9, 4.6, 4.3], costs: [28, 31, 34, 37, 40] },
      w: { key: 'w', name: 'Essence Flux', short: 'Marks champ/epic/turret; next hit detonates + mana.', range: 920, cooldowns: [10, 9.5, 9, 8.5, 8], costs: [50, 50, 50, 50, 50] },
      e: { key: 'e', name: 'Arcane Shift', short: 'Blink over walls + homing bolt at W/nearest target.', range: 420, cooldowns: [19, 17, 15, 13, 11], costs: [75, 75, 75, 75, 75] },
      r: { key: 'r', name: 'Trueshot Barrage', short: 'Global piercing golden wave dealing magic dmg.', range: 8000, cooldowns: [90, 75, 60], costs: [100, 100, 100] }
    }
  },
  lux: {
    id: 'lux',
    name: 'Lux',
    title: 'The Lady of Luminosity',
    roleLabel: 'SUPPORT',
    color: '#6ec0f5',
    accent: '#fff1a8',
    resourceType: 'mana',
    defaultD: 'flash',
    defaultF: 'ignite',
    baseHp: 580,
    hpPerLevel: 92,
    baseResource: 480,
    resourcePerLevel: 28,
    baseAd: 54,
    adPerLevel: 3.1,
    baseArmor: 23,
    armorPerLevel: 4.5,
    baseMr: 30,
    mrPerLevel: 1.3,
    baseAs: 0.70,
    asPerLevel: 0.02,
    moveSpeed: 335,
    attackRange: 510,
    ranged: true,
    attackWindupTicks: 5,
    boltSpeed: 1200,
    passiveName: 'Illumination',
    passiveShort: 'Spells mark enemies; auto or R detonates for bonus magic dmg.',
    abilities: {
      q: { key: 'q', name: 'Light Binding', short: 'Roots up to 2 enemies in a line for 1.75s.', range: 920, cooldowns: [10, 9.5, 9, 8.5, 8], costs: [50, 50, 50, 50, 50] },
      w: { key: 'w', name: 'Prismatic Barrier', short: 'Boomerang wand shielding allies twice.', range: 820, cooldowns: [12, 11.5, 11, 10.5, 10], costs: [60, 60, 60, 60, 60] },
      e: { key: 'e', name: 'Lucent Singularity', short: 'Slowing zone; recast E or expire to detonate.', range: 860, cooldowns: [10, 9.5, 9, 8.5, 8], costs: [70, 75, 80, 85, 90] },
      r: { key: 'r', name: 'Final Spark', short: 'Long-range laser beam detonating Illumination.', range: 2400, cooldowns: [60, 50, 40], costs: [100, 100, 100] }
    }
  }
};
