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
    moveSpeed: 350,
    attackRange: 165,
    ranged: false,
    attackWindupTicks: 6,
    boltSpeed: 0,
    passiveName: 'Perseverance',
    passiveShort: 'Regens 3% max HP/s after 6s out of champ/epic combat.',
    abilities: {
      q: { key: 'q', name: 'Decisive Strike', short: 'Cleanse slows, +35% MS, empowered Silence strike.', range: 210, cooldowns: [8, 8, 8, 8, 8], costs: [0, 0, 0, 0, 0] },
      w: { key: 'w', name: 'Courage', short: 'Shield + 30% damage reduction for 2.5s.', range: 0, cooldowns: [18, 16.5, 15, 13.5, 12], costs: [0, 0, 0, 0, 0] },
      e: { key: 'e', name: 'Judgment', short: 'Spin through units for 3s, dealing damage and shredding armor.', range: 210, cooldowns: [9, 9, 9, 9, 9], costs: [0, 0, 0, 0, 0] },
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
    moveSpeed: 355,
    attackRange: 155,
    ranged: false,
    attackWindupTicks: 5,
    boltSpeed: 0,
    passiveName: 'Flurry',
    passiveShort: 'After casting, next 2 attacks gain +40% AS & restore 20 Energy.',
    abilities: {
      q: { key: 'q', name: 'Sonic Wave / Strike', short: 'Mark the first enemy hit. Recast to dash to it and deal missing-HP damage.', range: 850, cooldowns: [9, 8.2, 7.4, 6.6, 5.8], costs: [50, 50, 50, 50, 50] },
      w: { key: 'w', name: 'Safeguard', short: 'Dash to an allied champion, minion or ward. Grants a shield and 15% omnivamp.', range: 550, cooldowns: [12, 11.5, 11, 10.5, 10], costs: [50, 50, 50, 50, 50] },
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
    moveSpeed: 338,
    attackRange: 490,
    ranged: true,
    attackWindupTicks: 5,
    boltSpeed: 1200,
    passiveName: 'Essence Theft',
    passiveShort: 'Every 6 minion kills or champ takedowns heal Ahri.',
    abilities: {
      q: { key: 'q', name: 'Orb of Deception', short: 'Boomerang orb: Magic out, True damage returning.', range: 780, cooldowns: [7, 7, 7, 7, 7], costs: [55, 65, 75, 85, 95] },
      w: { key: 'w', name: 'Fox-Fire', short: '+35% MS burst + 3 auto-targeting flame bolts.', range: 560, cooldowns: [8, 7, 6, 5, 4], costs: [30, 30, 30, 30, 30] },
      e: { key: 'e', name: 'Charm', short: 'Charm the first enemy hit, including minions and monsters.', range: 820, cooldowns: [12, 11.5, 11, 10.5, 10], costs: [60, 60, 60, 60, 60] },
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
      q: { key: 'q', name: 'Mystic Shot', short: 'Stops at the first enemy hit and reduces all ability cooldowns by 1.5s.', range: 920, cooldowns: [5.5, 5.2, 4.9, 4.6, 4.3], costs: [28, 31, 34, 37, 40] },
      w: { key: 'w', name: 'Essence Flux', short: 'Passes through minions and small camps. Marks champions, epic monsters or structures.', range: 920, cooldowns: [10, 9.5, 9, 8.5, 8], costs: [50, 50, 50, 50, 50] },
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
  },
  darius: {
    id: 'darius',
    name: 'Darius',
    title: 'The Hand of Noxus',
    roleLabel: 'TOP',
    color: '#9e262e',
    accent: '#ff6e54',
    resourceType: 'mana',
    defaultD: 'flash',
    defaultF: 'ghost',
    baseHp: 680,
    hpPerLevel: 112,
    baseResource: 263,
    resourcePerLevel: 57,
    baseAd: 68,
    adPerLevel: 5.0,
    baseArmor: 39,
    armorPerLevel: 5.2,
    baseMr: 32,
    mrPerLevel: 2.0,
    baseAs: 0.68,
    asPerLevel: 0.015,
    moveSpeed: 348,
    attackRange: 175,
    ranged: false,
    attackWindupTicks: 6,
    boltSpeed: 0,
    passiveName: 'Hemorrhage',
    passiveShort: 'Hits stack bleed (max 5). At 5 stacks gain Noxian Might (+AD).',
    abilities: {
      q: { key: 'q', name: 'Decimate', short: '0.65s windup ring; outer blade bleeds & heals missing HP.', range: 280, cooldowns: [9, 8, 7, 6, 5], costs: [25, 30, 35, 40, 45] },
      w: { key: 'w', name: 'Crippling Strike', short: 'Empowered slow strike; refunds mana & CD on kill.', range: 220, cooldowns: [7, 6.5, 6, 5.5, 5], costs: [40, 40, 40, 40, 40] },
      e: { key: 'e', name: 'Apprehend', short: 'Cone axe pull + slow; passive armor penetration.', range: 380, cooldowns: [18, 16, 14, 12, 10], costs: [70, 70, 70, 70, 70] },
      r: { key: 'r', name: 'Noxian Guillotine', short: 'True dmg execute (+20%/bleed). Resets CD on kill!', range: 380, cooldowns: [100, 85, 70], costs: [100, 100, 0] }
    }
  },
  master_yi: {
    id: 'master_yi',
    name: 'Master Yi',
    title: 'The Wuju Bladesman',
    roleLabel: 'JUNGLE',
    color: '#348c7a',
    accent: '#9cf5c4',
    resourceType: 'mana',
    defaultD: 'flash',
    defaultF: 'smite',
    baseHp: 620,
    hpPerLevel: 99,
    baseResource: 251,
    resourcePerLevel: 42,
    baseAd: 65,
    adPerLevel: 2.8,
    baseArmor: 33,
    armorPerLevel: 4.2,
    baseMr: 32,
    mrPerLevel: 2.0,
    baseAs: 0.78,
    asPerLevel: 0.03,
    moveSpeed: 360,
    attackRange: 160,
    ranged: false,
    attackWindupTicks: 5,
    boltSpeed: 0,
    passiveName: 'Double Strike',
    passiveShort: 'Every 4th basic attack strikes twice.',
    abilities: {
      q: { key: 'q', name: 'Alpha Strike', short: 'Untargetable bounce slash (up to 4 targets). Autos cut CD.', range: 520, cooldowns: [16, 15, 14, 13, 12], costs: [50, 55, 60, 65, 70] },
      w: { key: 'w', name: 'Meditate', short: 'Channel heal + 55% damage reduction.', range: 0, cooldowns: [9, 9, 9, 9, 9], costs: [40, 40, 40, 40, 40] },
      e: { key: 'e', name: 'Wuju Style', short: 'Bonus True Damage on-hit for 5s.', range: 0, cooldowns: [14, 14, 14, 14, 14], costs: [0, 0, 0, 0, 0] },
      r: { key: 'r', name: 'Highlander', short: 'Gain speed, slow immunity and ghosting. Kills extend the effect.', range: 0, cooldowns: [75, 75, 75], costs: [100, 100, 100] }
    }
  },
  yasuo: {
    id: 'yasuo',
    name: 'Yasuo',
    title: 'The Unforgiven',
    roleLabel: 'MID',
    color: '#3c5e8a',
    accent: '#82d8ff',
    resourceType: 'none',
    defaultD: 'flash',
    defaultF: 'ignite',
    baseHp: 600,
    hpPerLevel: 108,
    baseResource: 0,
    resourcePerLevel: 0,
    baseAd: 62,
    adPerLevel: 3.0,
    baseArmor: 30,
    armorPerLevel: 4.6,
    baseMr: 32,
    mrPerLevel: 2.0,
    baseAs: 0.76,
    asPerLevel: 0.032,
    moveSpeed: 352,
    attackRange: 175,
    ranged: false,
    attackWindupTicks: 5,
    boltSpeed: 0,
    passiveName: 'Way of the Wanderer',
    passiveShort: 'Moving charges Flow shield. Crit Chance doubled!',
    abilities: {
      q: { key: 'q', name: 'Steel Tempest', short: 'Thrust line; 3rd Q launches Airborne Tornado!', range: 360, cooldowns: [4, 4, 4, 4, 4], costs: [0, 0, 0, 0, 0] },
      w: { key: 'w', name: 'Wind Wall', short: '3.5s barrier destroying all enemy projectiles.', range: 340, cooldowns: [22, 20, 18, 16, 14], costs: [0, 0, 0, 0, 0] },
      e: { key: 'e', name: 'Sweeping Blade', short: 'Dash through an enemy. Cast Q during the dash to strike around the landing point.', range: 380, cooldowns: [1.2, 1.0, 0.8, 0.6, 0.5], costs: [0, 0, 0, 0, 0] },
      r: { key: 'r', name: 'Last Breath', short: 'Blink to Airborne enemy, suspend & gain +35% Armor Pen.', range: 950, cooldowns: [70, 50, 30], costs: [0, 0, 0] }
    }
  },
  jinx: {
    id: 'jinx',
    name: 'Jinx',
    title: 'The Loose Cannon',
    roleLabel: 'ADC',
    color: '#2e67b8',
    accent: '#ff69b4',
    resourceType: 'mana',
    defaultD: 'flash',
    defaultF: 'heal',
    baseHp: 610,
    hpPerLevel: 100,
    baseResource: 260,
    resourcePerLevel: 50,
    baseAd: 60,
    adPerLevel: 3.15,
    baseArmor: 26,
    armorPerLevel: 4.7,
    baseMr: 30,
    mrPerLevel: 1.3,
    baseAs: 0.72,
    asPerLevel: 0.015,
    moveSpeed: 332,
    attackRange: 500,
    ranged: true,
    attackWindupTicks: 5,
    boltSpeed: 1380,
    passiveName: 'Get Excited!',
    passiveShort: 'Champion, turret or epic takedowns grant ghosting and a burst of movement and attack speed.',
    abilities: {
      q: { key: 'q', name: 'Switcheroo!', short: 'Toggle Pow-Pow (AS) vs Fishbones (+range AoE rockets).', range: 0, cooldowns: [0.9, 0.9, 0.9, 0.9, 0.9], costs: [0, 0, 0, 0, 0] },
      w: { key: 'w', name: 'Zap!', short: 'Hits the first enemy for physical damage and a 45% slow.', range: 980, cooldowns: [8, 7, 6, 5, 4], costs: [40, 45, 50, 55, 60] },
      e: { key: 'e', name: 'Flame Chompers!', short: 'Toss 3 arming traps that root enemies.', range: 680, cooldowns: [18, 16, 14, 12, 10], costs: [70, 70, 70, 70, 70] },
      r: { key: 'r', name: 'Super Mega Death Rocket!', short: 'Global rocket exploding on first champ (missing-HP AoE).', range: 8000, cooldowns: [75, 60, 45], costs: [100, 100, 100] }
    }
  },
  thresh: {
    id: 'thresh',
    name: 'Thresh',
    title: 'The Chain Warden',
    roleLabel: 'SUPPORT',
    color: '#207a60',
    accent: '#63ffbe',
    resourceType: 'mana',
    defaultD: 'flash',
    defaultF: 'exhaust',
    baseHp: 620,
    hpPerLevel: 112,
    baseResource: 274,
    resourcePerLevel: 44,
    baseAd: 56,
    adPerLevel: 2.2,
    baseArmor: 34,
    armorPerLevel: 0,
    baseMr: 30,
    mrPerLevel: 1.5,
    baseAs: 0.66,
    asPerLevel: 0.035,
    moveSpeed: 340,
    attackRange: 400,
    ranged: true,
    attackWindupTicks: 6,
    boltSpeed: 1150,
    passiveName: 'Damnation',
    passiveShort: 'Collect fallen Souls for permanent +1.5 Armor & +1.5 AP each.',
    abilities: {
      q: { key: 'q', name: 'Death Sentence', short: 'Stun the first enemy hit. Recast to dash to the hooked target.', range: 880, cooldowns: [14, 13, 12, 11, 10], costs: [60, 60, 60, 60, 60] },
      w: { key: 'w', name: 'Dark Passage', short: 'Shield allies. Take the lantern to dash to Thresh.', range: 720, cooldowns: [16, 15, 14, 13, 12], costs: [50, 55, 60, 65, 70] },
      e: { key: 'e', name: 'Flay', short: 'Directional sweep pushing enemies + slow.', range: 260, cooldowns: [11, 10.5, 10, 9.5, 9], costs: [60, 65, 70, 75, 80] },
      r: { key: 'r', name: 'The Box', short: 'Summon 5 spectral walls dealing dmg + 90% slow.', range: 240, cooldowns: [90, 75, 60], costs: [100, 100, 100] }
    }
  }
};
