import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_ROOT = path.resolve(__dirname, '../packages/client/public/assets');

const CHAMPIONS = [
  { id: 'garen', ddId: 'Garen' },
  { id: 'lee_sin', ddId: 'LeeSin' },
  { id: 'ahri', ddId: 'Ahri' },
  { id: 'ezreal', ddId: 'Ezreal' },
  { id: 'lux', ddId: 'Lux' }
];

const SUMMONERS = [
  { id: 'flash', file: 'SummonerFlash.png' },
  { id: 'ignite', file: 'SummonerDot.png' },
  { id: 'heal', file: 'SummonerHeal.png' },
  { id: 'exhaust', file: 'SummonerExhaust.png' },
  { id: 'smite', file: 'SummonerSmite.png' },
  { id: 'ghost', file: 'SummonerHaste.png' }
];

const ITEMS = {
  dorans_blade: 1055,
  dorans_ring: 1056,
  dorans_shield: 1054,
  health_potion: 2003,
  boots: 1001,
  berserkers: 3006,
  sorcerers: 3020,
  steelcaps: 3047,
  mercs: 3111,
  ionian: 3158,
  trinity_force: 3078,
  black_cleaver: 3071,
  infinity_edge: 3031,
  lord_dominiks: 3036,
  kraken_slayer: 6672,
  essence_reaver: 3508,
  rapid_firecannon: 3094,
  deaths_dance: 6333,
  ludens: 6655,
  rabadons: 3089,
  void_staff: 3135,
  liandrys: 6653,
  rylais: 3116,
  sunfire: 3068,
  thornmail: 3075,
  spirit_visage: 3065,
  warmogs: 3083
};

async function downloadFile(url, dest, { optional = false } = {}) {
  const res = await fetch(url);
  if (!res.ok) {
    if (optional) {
      console.warn(`WARN: skipped ${dest} (${res.status} ${url})`);
      return 0;
    }
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) {
    if (optional) {
      console.warn(`WARN: tiny payload skipped ${dest} (${buf.length} bytes)`);
      return 0;
    }
    throw new Error(`Unexpected small payload for ${url}: ${buf.length} bytes`);
  }
  await writeFile(dest, buf);
  return buf.length;
}

async function main() {
  for (const sub of ['champions', 'skills', 'summoners', 'items']) {
    await mkdir(path.join(ASSETS_ROOT, sub), { recursive: true });
  }

  const verRes = await fetch('https://ddragon.leagueoflegends.com/api/versions.json');
  if (!verRes.ok) throw new Error(`Failed to fetch versions.json: ${verRes.status}`);
  const versions = await verRes.json();
  const ver = versions[0];
  console.log(`Using Riot Data Dragon version: ${ver}`);

  let totalFiles = 0;
  let totalBytes = 0;

  // Champions + skills (P, Q, W, E, R)
  for (const { id, ddId } of CHAMPIONS) {
    const dataUrl = `https://ddragon.leagueoflegends.com/cdn/${ver}/data/en_US/champion/${ddId}.json`;
    const dataRes = await fetch(dataUrl);
    if (!dataRes.ok) throw new Error(`Failed to fetch champion data for ${ddId}: ${dataRes.status}`);
    const json = await dataRes.json();
    const champ = json.data[ddId];
    if (!champ) throw new Error(`Missing data.${ddId} in ${dataUrl}`);

    const avatarBytes = await downloadFile(
      `https://ddragon.leagueoflegends.com/cdn/${ver}/img/champion/${ddId}.png`,
      path.join(ASSETS_ROOT, 'champions', `${id}.png`)
    );
    totalFiles++;
    totalBytes += avatarBytes;

    const pBytes = await downloadFile(
      `https://ddragon.leagueoflegends.com/cdn/${ver}/img/passive/${champ.passive.image.full}`,
      path.join(ASSETS_ROOT, 'skills', `${id}_p.png`)
    );
    totalFiles++;
    totalBytes += pBytes;

    const keys = ['q', 'w', 'e', 'r'];
    for (let i = 0; i < 4; i++) {
      const spellImg = champ.spells[i].image.full;
      const b = await downloadFile(
        `https://ddragon.leagueoflegends.com/cdn/${ver}/img/spell/${spellImg}`,
        path.join(ASSETS_ROOT, 'skills', `${id}_${keys[i]}.png`)
      );
      totalFiles++;
      totalBytes += b;
    }
    console.log(`  [champ] ${id} (${ddId}): avatar + P/Q/W/E/R downloaded`);
  }

  // Summoner spells + Stealth Ward trinket
  for (const s of SUMMONERS) {
    const b = await downloadFile(
      `https://ddragon.leagueoflegends.com/cdn/${ver}/img/spell/${s.file}`,
      path.join(ASSETS_ROOT, 'summoners', `${s.id}.png`)
    );
    totalFiles++;
    totalBytes += b;
  }
  const wardBytes = await downloadFile(
    `https://ddragon.leagueoflegends.com/cdn/${ver}/img/item/3340.png`,
    path.join(ASSETS_ROOT, 'summoners', 'ward.png')
  );
  totalFiles++;
  totalBytes += wardBytes;
  console.log(`  [summoners] flash, ignite, smite, ward downloaded`);

  // Item icons
  let itemCount = 0;
  for (const [itemId, riotId] of Object.entries(ITEMS)) {
    const b = await downloadFile(
      `https://ddragon.leagueoflegends.com/cdn/${ver}/img/item/${riotId}.png`,
      path.join(ASSETS_ROOT, 'items', `${itemId}.png`),
      { optional: true }
    );
    if (b > 0) {
      totalFiles++;
      totalBytes += b;
      itemCount++;
    }
  }
  console.log(`  [items] ${itemCount}/${Object.keys(ITEMS).length} downloaded`);
  console.log(`Done! ${totalFiles} files (${(totalBytes / 1024).toFixed(1)} KB) saved to ${ASSETS_ROOT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
