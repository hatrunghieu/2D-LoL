import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';

const INPUT = resolve("E:/Projects/2D-LoL/Summoner's_Rift_Minimap.webp");
const OUT_TS = resolve('E:/Projects/2D-LoL/packages/shared/src/riftTerrainData.ts');
const PUBLIC_COPY = resolve('E:/Projects/2D-LoL/packages/client/public/rift-minimap.webp');
const DIM = 200;

// Terrain codes:
// 0 = WALL
// 1 = GROUND (lanes, jungle corridors, alcoves)
// 2 = RIVER (river + Baron/Dragon pits)
// 3 = BLUE_BASE
// 4 = RED_BASE
// 5 = BLUE_FOUNTAIN
// 6 = RED_FOUNTAIN

const { data, info } = await sharp(INPUT)
  .resize(DIM, DIM, { fit: 'fill', kernel: 'lanczos3' })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

console.log(`Decoded ${INPUT} -> ${info.width}x${info.height} (${info.channels} ch)`);

const grid = new Uint8Array(DIM * DIM);

for (let y = 0; y < DIM; y++) {
  for (let x = 0; x < DIM; x++) {
    const i = (y * DIM + x) * info.channels;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const nx = x / (DIM - 1);
    const ny = y / (DIM - 1);

    let code = 0;
    if (lum < 48) {
      code = 0; // WALL (dark navy/black cliffs & outer border)
    } else if (Math.hypot(nx - 0.045, ny - 0.955) < 0.058) {
      code = 5; // BLUE_FOUNTAIN
    } else if (Math.hypot(nx - 0.955, ny - 0.045) < 0.058) {
      code = 6; // RED_FOUNTAIN
    } else if (b > 95 && b > r + 35 && g > 75 && !(nx < 0.36 && ny > 0.64) && !(nx > 0.64 && ny < 0.36)) {
      code = 2; // RIVER (teal/cyan water & Baron/Dragon pits)
    } else if (nx < 0.38 && ny > 0.62 && b > r + 2 && !(r > 120 && g > 125 && b < 118)) {
      code = 3; // BLUE_BASE (cool slate-blue)
    } else if (nx > 0.62 && ny < 0.38 && b > r + 2 && !(r > 120 && g > 125 && b < 118)) {
      code = 4; // RED_BASE (cool slate-blue)
    } else {
      code = 1; // GROUND (olive-tan lanes, alcoves, jungle paths)
    }
    grid[y * DIM + x] = code;
  }
}

// 1-pass noise cleanup: remove isolated 1-cell wall specks surrounded by >= 6 walkable neighbors
const cleaned = new Uint8Array(grid);
for (let y = 1; y < DIM - 1; y++) {
  for (let x = 1; x < DIM - 1; x++) {
    if (grid[y * DIM + x] !== 0) continue;
    let walk = 0;
    let river = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const c = grid[(y + dy) * DIM + (x + dx)];
        if (c > 0) walk++;
        if (c === 2) river++;
      }
    }
    if (walk >= 6) cleaned[y * DIM + x] = river >= 4 ? 2 : 1;
  }
}

// Ensure Blue and Red fountain centers are walkable
for (const [fx, fy, fc] of [[8, DIM - 9, 5], [DIM - 9, 8, 6]]) {
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (dx * dx + dy * dy <= 25) {
        const x = Math.max(0, Math.min(DIM - 1, fx + dx));
        const y = Math.max(0, Math.min(DIM - 1, fy + dy));
        cleaned[y * DIM + x] = fc;
      }
    }
  }
}

// Compute exact Baron Pit and Dragon Pit centers from river pixels inside the pit pockets
function centroidOfRiver(xMin, xMax, yMin, yMax) {
  let sx = 0, sy = 0, cnt = 0;
  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      if (cleaned[y * DIM + x] === 2) {
        sx += x;
        sy += y;
        cnt++;
      }
    }
  }
  return cnt > 0 ? { cx: sx / cnt, cy: sy / cnt, count: cnt } : { cx: 0, cy: 0, count: 0 };
}

const baronInfo = centroidOfRiver(58, 78, 46, 68);
const dragonInfo = centroidOfRiver(122, 142, 132, 154);
console.log('Baron Pit cell centroid:', baronInfo, 'world:', Math.round(baronInfo.cx * 40), Math.round(baronInfo.cy * 40));
console.log('Dragon Pit cell centroid:', dragonInfo, 'world:', Math.round(dragonInfo.cx * 40), Math.round(dragonInfo.cy * 40));

// BFS connectivity check from Blue Fountain
const visited = new Uint8Array(DIM * DIM);
const q = [((DIM - 9) * DIM) + 8];
visited[q[0]] = 1;
let head = 0;
while (head < q.length) {
  const cur = q[head++];
  const x = cur % DIM;
  const y = Math.floor(cur / DIM);
  for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= DIM || ny >= DIM) continue;
    const ni = ny * DIM + nx;
    if (!visited[ni] && cleaned[ni] > 0) {
      visited[ni] = 1;
      q.push(ni);
    }
  }
}

const counts = [0, 0, 0, 0, 0, 0, 0];
for (const c of cleaned) counts[c]++;
console.log('Terrain cell counts [WALL, GROUND, RIVER, BLUE_BASE, RED_BASE, B_FOUNT, R_FOUNT]:', counts);
console.log('BFS reachable walkable cells:', q.length);
console.log('Red Fountain reachable:', Boolean(visited[8 * DIM + (DIM - 9)]));
console.log('Mid (100,100) reachable:', Boolean(visited[100 * DIM + 100]));
console.log('Top-left corner (18,18) reachable:', Boolean(visited[18 * DIM + 18]));
console.log('Bot-right corner (182,182) reachable:', Boolean(visited[182 * DIM + 182]));
console.log('Baron Pit reachable:', Boolean(visited[Math.round(baronInfo.cy) * DIM + Math.round(baronInfo.cx)]));
console.log('Dragon Pit reachable:', Boolean(visited[Math.round(dragonInfo.cy) * DIM + Math.round(dragonInfo.cx)]));

// Print 50x50 ASCII preview
const chars = ['#', '.', '~', 'b', 'r', 'B', 'R'];
console.log('\nASCII Preview (50x50):');
for (let y = 0; y < DIM; y += 4) {
  let line = '';
  for (let x = 0; x < DIM; x += 4) {
    line += chars[cleaned[y * DIM + x]];
  }
  console.log(line);
}

// RLE encode cleaned 200x200 grid -> flat number[] of [value, count, value, count, ...]
const rle = [];
let curVal = cleaned[0];
let runLen = 1;
for (let i = 1; i < cleaned.length; i++) {
  const v = cleaned[i];
  if (v === curVal) runLen++;
  else {
    rle.push(curVal, runLen);
    curVal = v;
    runLen = 1;
  }
}
rle.push(curVal, runLen);

const baronX = Math.round(baronInfo.cx * 40 + 20);
const baronY = Math.round(baronInfo.cy * 40 + 20);
const dragonX = Math.round(dragonInfo.cx * 40 + 20);
const dragonY = Math.round(dragonInfo.cy * 40 + 20);

mkdirSync(dirname(OUT_TS), { recursive: true });
const tsContent = `// Auto-generated by scripts/extract-rift-map.mjs from Summoner's_Rift_Minimap.webp
// Terrain codes: 0=WALL, 1=GROUND, 2=RIVER, 3=BLUE_BASE, 4=RED_BASE, 5=BLUE_FOUNTAIN, 6=RED_FOUNTAIN
export const TERRAIN_DIM = ${DIM};
export const EXTRACTED_BARON_PIT = { x: ${baronX}, y: ${baronY} } as const;
export const EXTRACTED_DRAGON_PIT = { x: ${dragonX}, y: ${dragonY} } as const;

export const TERRAIN_RLE: readonly number[] = [
${rle.reduce((acc, v, idx) => acc + v + (idx < rle.length - 1 ? ',' : '') + ((idx + 1) % 32 === 0 ? '\n' : ''), '')}
];

let cachedGrid: Uint8Array | null = null;
export function decodeTerrainGrid(): Uint8Array {
  if (cachedGrid) return cachedGrid;
  const out = new Uint8Array(TERRAIN_DIM * TERRAIN_DIM);
  let pos = 0;
  for (let i = 0; i < TERRAIN_RLE.length; i += 2) {
    const val = TERRAIN_RLE[i]!;
    const count = TERRAIN_RLE[i + 1]!;
    out.fill(val, pos, pos + count);
    pos += count;
  }
  cachedGrid = out;
  return out;
}
`;

writeFileSync(OUT_TS, tsContent, 'utf8');
mkdirSync(dirname(PUBLIC_COPY), { recursive: true });
copyFileSync(INPUT, PUBLIC_COPY);
console.log(`\nWrote ${OUT_TS} (${rle.length / 2} runs, ${(tsContent.length / 1024).toFixed(1)} KB) and copied minimap to ${PUBLIC_COPY}`);
