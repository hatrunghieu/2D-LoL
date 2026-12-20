import { ALL_CHAMPIONS, type AbilityKey, type ChampionId, type SummonerSpellId } from '@glasswake/shared';

export function champAvatarUrl(id: ChampionId): string {
  return `/assets/champions/${id}.png`;
}

export function skillIconUrl(id: ChampionId, key: 'p' | AbilityKey): string {
  return `/assets/skills/${id}_${key}.png`;
}

export function summonerIconUrl(id: SummonerSpellId | 'ward'): string {
  return `/assets/summoners/${id}.png`;
}

export function itemIconUrl(id: string): string {
  return `/assets/items/${id}.png`;
}

export class AssetCache {
  private championImgs = new Map<ChampionId, HTMLImageElement>();

  constructor() {
    for (const id of ALL_CHAMPIONS) {
      const img = new Image();
      img.decoding = 'async';
      img.src = champAvatarUrl(id);
      this.championImgs.set(id, img);
    }
  }

  public getChampionImg(id: ChampionId): HTMLImageElement | null {
    const img = this.championImgs.get(id);
    if (!img || !img.complete || img.naturalWidth === 0) return null;
    return img;
  }
}
