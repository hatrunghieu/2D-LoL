import {
  ALL_CHAMPIONS,
  ALL_SUMMONER_SPELLS,
  CHAMPION_SPECS,
  CHAMPIONS_BY_ROLE,
  computePurchasePlan,
  FOUNTAIN_SHOP_RADIUS,
  getTeamFountain,
  ITEM_BY_ID,
  ITEMS,
  LEVEL_XP,
  RECOMMENDED_ITEMS,
  ROLE_BY_CHAMPION,
  SUMMONER_SPELLS,
  TICK_RATE,
  type AbilityKey,
  type BotDifficulty,
  type ChampionId,
  type RiftSnapshot,
  type Role,
  type RoomStateInfo,
  type SummonerSpellId,
  type Team
} from '@glasswake/shared';
import { AssetCache, champAvatarUrl, itemIconUrl, skillIconUrl, summonerIconUrl } from './assets.js';
import { AudioEngine } from './audio.js';
import { Camera } from './camera.js';
import { InputController, type CastMode } from './input.js';
import { RiftRenderer } from './renderer.js';
import { RiftTileCache } from './tileCache.js';
import { LocalRiftTransport, type IGameTransport } from './transport.js';
import { WebSocketRiftTransport } from './wsTransport.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('arena-canvas');
const reconnectDialog = $<HTMLDialogElement>('reconnect-dialog');
const ctx = canvas.getContext('2d')!;

const camera = new Camera();
const tileCache = new RiftTileCache();
const assets = new AssetCache();
const renderer = new RiftRenderer(tileCache, assets);
const audio = new AudioEngine();
let hudChampLoaded: ChampionId | null = null;
let hudSpellsLoaded = '';

let mode: 'solo' | 'practice' | 'mp' = 'solo';
let selectedTeam: Team = 'blue';
let selectedChamp: ChampionId = 'ahri';
let selectedDifficulty: BotDifficulty = 'normal';
let lobbyReady = false;
let selectedSpellD: SummonerSpellId = CHAMPION_SPECS.ahri.defaultD;
let selectedSpellF: SummonerSpellId = CHAMPION_SPECS.ahri.defaultF;
let shopOpen = false;
let settingsOpen = false;
let shopCat = 'rec';
let shopSearchQuery = '';
let shopLayoutKey = '';
let shopGold = -1;
const shopPrices = new Map<HTMLButtonElement, number>();
let roleFilter: 'all' | Role = 'all';
let lastBuffSig = '';
let lastAllySig = '';
let lastTargetSig = '';
let transport: IGameTransport | null = null;
let latestSnap: RiftSnapshot | null = null;
let inGame = false;
let resultShown = false;
let announcerUntil = 0;

const PREFS_KEY = 'lol2d_prefs_v1';
interface SavedPrefs {
  castMode?: CastMode;
  sfxVolume?: number;
  muted?: boolean;
  wasdPan?: boolean;
  botDifficulty?: BotDifficulty;
  playerName?: string;
  selectedChamp?: ChampionId;
  selectedTeam?: Team;
}

function loadPrefs(): SavedPrefs {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as SavedPrefs;
  } catch {
    return {};
  }
}

function savePrefs(): void {
  try {
    const data: SavedPrefs = {
      castMode: input.castMode,
      sfxVolume: Math.round(audio.volume * 100),
      muted: audio.muted,
      wasdPan: input.wasdPan,
      botDifficulty: selectedDifficulty,
      playerName: ($<HTMLInputElement>('player-name-input'))?.value.trim() || 'Summoner',
      selectedChamp,
      selectedTeam
    };
    localStorage.setItem(PREFS_KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

// Floating Hextech Tooltip Controller
const tooltipEl = $('lol-tooltip');
function positionTooltip(clientX: number, clientY: number): void {
  const pad = 12;
  const w = tooltipEl.offsetWidth || 240;
  const h = tooltipEl.offsetHeight || 100;
  let x = clientX + 14;
  let y = clientY - h - 12;
  if (x + w > window.innerWidth - pad) x = Math.max(pad, window.innerWidth - w - pad);
  if (y < pad) y = Math.min(window.innerHeight - h - pad, clientY + 18);
  tooltipEl.style.left = `${x}px`;
  tooltipEl.style.top = `${y}px`;
}

function showTooltip(e: MouseEvent, html: string): void {
  tooltipEl.innerHTML = html;
  tooltipEl.classList.remove('hidden');
  positionTooltip(e.clientX, e.clientY);
}

function hideTooltip(): void {
  tooltipEl.classList.add('hidden');
}

function bindTooltip(el: HTMLElement, getHtml: () => string | null): void {
  el.addEventListener('mouseenter', (e) => {
    const html = getHtml();
    if (html) showTooltip(e, html);
  });
  el.addEventListener('mousemove', (e) => {
    if (!tooltipEl.classList.contains('hidden')) positionTooltip(e.clientX, e.clientY);
  });
  el.addEventListener('mouseleave', hideTooltip);
}

const input = new InputController(
  canvas,
  camera,
  () => latestSnap,
  () => transport?.getMeta().team ?? selectedTeam,
  (cmd) => transport?.sendCommand(cmd),
  () => toggleShop(),
  () => {
    camera.locked = !camera.locked;
    $('hud-lock-btn').textContent = camera.locked ? 'Cam: Lock' : 'Cam: Free';
  }
);

function renderChampSpotlight(): void {
  const spec = CHAMPION_SPECS[selectedChamp];
  const el = $('champ-spotlight');
  el.innerHTML = `
    <img src="${champAvatarUrl(selectedChamp)}" alt="${spec.name}" />
    <div class="champ-spotlight-body">
      <div class="champ-spotlight-title">${spec.name} — ${spec.title} <span style="color:#8ad6ff;font-size:10px;margin-left:6px;">${spec.roleLabel}</span></div>
      <div class="champ-spotlight-desc"><b>P</b> ${spec.passiveName} · <b>Q</b> ${spec.abilities.q.name} · <b>W</b> ${spec.abilities.w.name} · <b>E</b> ${spec.abilities.e.name} · <b>R</b> ${spec.abilities.r.name}</div>
    </div>
  `;
}

function buildChampGrid(): void {
  const grid = $('champ-select');
  grid.innerHTML = '';
  // 2 rows × 5 columns grouped by role: Top, Jungle, Mid, ADC, Support
  const ordered: ChampionId[] = [
    CHAMPIONS_BY_ROLE.top[0], CHAMPIONS_BY_ROLE.jungle[0], CHAMPIONS_BY_ROLE.mid[0], CHAMPIONS_BY_ROLE.adc[0], CHAMPIONS_BY_ROLE.support[0],
    CHAMPIONS_BY_ROLE.top[1], CHAMPIONS_BY_ROLE.jungle[1], CHAMPIONS_BY_ROLE.mid[1], CHAMPIONS_BY_ROLE.adc[1], CHAMPIONS_BY_ROLE.support[1]
  ].filter((cid) => roleFilter === 'all' || ROLE_BY_CHAMPION[cid] === roleFilter);
  for (const cid of ordered) {
    const spec = CHAMPION_SPECS[cid];
    const btn = document.createElement('button');
    btn.className = `champ-card${cid === selectedChamp ? ' active' : ''}`;
    btn.dataset.champ = cid;
    const skillStrip = (['p', 'q', 'w', 'e', 'r'] as const)
      .map((k) => {
        const title = k === 'p' ? `${spec.passiveName}: ${spec.passiveShort}` : `${spec.abilities[k].name}: ${spec.abilities[k].short}`;
        return `<div class="champ-skill-mini" title="${title.replace(/"/g, '&quot;')}"><img src="${skillIconUrl(cid, k)}" alt="${k.toUpperCase()}" /><span>${k.toUpperCase()}</span></div>`;
      })
      .join('');
    btn.innerHTML = `
      <div class="champ-card-head">
        <img class="champ-card-avatar" src="${champAvatarUrl(cid)}" alt="${spec.name}" />
        <div>
          <div class="champ-card-name">${spec.name}</div>
          <div class="champ-card-role">${spec.roleLabel}</div>
        </div>
      </div>
      <div class="champ-card-skills">${skillStrip}</div>
      <div class="champ-card-kit">
        <b>Q</b> ${spec.abilities.q.name}<br/>
        <b>W</b> ${spec.abilities.w.name}<br/>
        <b>E</b> ${spec.abilities.e.name}<br/>
        <b>R</b> ${spec.abilities.r.name}
      </div>
    `;
    btn.addEventListener('click', () => {
      selectedChamp = cid;
      selectedSpellD = spec.defaultD;
      selectedSpellF = spec.defaultF;
      renderSpellPickers();
      renderChampSpotlight();
      savePrefs();
      grid.querySelectorAll('.champ-card').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
    });
    grid.appendChild(btn);
  }
  renderChampSpotlight();
}
buildChampGrid();

document.querySelectorAll('#role-filter .rf-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#role-filter .rf-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    roleFilter = (btn as HTMLElement).dataset.role as 'all' | Role;
    buildChampGrid();
  });
});

function renderSpellPickers(): void {
  const renderRow = (elId: string, active: SummonerSpellId, isD: boolean) => {
    const row = $(elId);
    row.innerHTML = '';
    for (const sp of ALL_SUMMONER_SPELLS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `spell-pick-btn${sp === active ? ' active' : ''}`;
      btn.title = SUMMONER_SPELLS[sp].name;
      btn.innerHTML = `<img src="${summonerIconUrl(sp)}" alt="${SUMMONER_SPELLS[sp].name}" />`;
      btn.addEventListener('click', () => {
        if (isD) {
          if (selectedSpellF === sp) selectedSpellF = selectedSpellD;
          selectedSpellD = sp;
        } else {
          if (selectedSpellD === sp) selectedSpellD = selectedSpellF;
          selectedSpellF = sp;
        }
        renderSpellPickers();
      });
      row.appendChild(btn);
    }
  };
  renderRow('spell-d-picker', selectedSpellD, true);
  renderRow('spell-f-picker', selectedSpellF, false);
}
renderSpellPickers();

function populateLobbySelects(): void {
  const cSel = $<HTMLSelectElement>('lobby-champ-select');
  cSel.innerHTML = ALL_CHAMPIONS.map((c) => `<option value="${c}">${CHAMPION_SPECS[c].name}</option>`).join('');
  const spOpts = ALL_SUMMONER_SPELLS.map((sp) => `<option value="${sp}">${SUMMONER_SPELLS[sp].name}</option>`).join('');
  $<HTMLSelectElement>('lobby-d-select').innerHTML = spOpts;
  $<HTMLSelectElement>('lobby-f-select').innerHTML = spOpts;
}
populateLobbySelects();

function formatClock(ticks: number): string {
  const s = Math.floor(ticks / TICK_RATE);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function showAnnouncer(text: string): void {
  const el = $('announcer');
  el.textContent = text;
  el.classList.remove('hidden');
  announcerUntil = performance.now() + 2600;
}

function pushKillFeed(text: string, killerChamp?: ChampionId, victimChamp?: ChampionId): void {
  const feed = $('kill-feed');
  const row = document.createElement('div');
  row.className = 'kf-row';
  if (killerChamp && victimChamp) {
    row.innerHTML = `<img class="mini-avatar" src="${champAvatarUrl(killerChamp)}" alt="" /><span>${text}</span><img class="mini-avatar" src="${champAvatarUrl(victimChamp)}" alt="" />`;
  } else {
    row.textContent = text;
  }
  feed.prepend(row);
  while (feed.children.length > 5) feed.lastElementChild?.remove();
  setTimeout(() => row.remove(), 8000);
}

function toggleSettings(force?: boolean): void {
  settingsOpen = force !== undefined ? force : !settingsOpen;
  if (settingsOpen) {
    if (shopOpen) toggleShop(false);
    input.clearTransientState();
    hideTooltip();
  }
  $('settings-modal').classList.toggle('hidden', !settingsOpen);
}

function toggleShop(force?: boolean): void {
  shopOpen = force !== undefined ? force : !shopOpen;
  if (shopOpen && settingsOpen) toggleSettings(false);
  $('shop-modal').classList.toggle('hidden', !shopOpen);
  if (shopOpen) {
    renderShop();
  } else {
    shopSearchQuery = '';
    const si = $<HTMLInputElement>('shop-search');
    if (si) {
      si.value = '';
      if (document.activeElement === si) si.blur();
    }
    hideTooltip();
  }
}

function lockKeyboardShortcuts(): void {
  const kb = (navigator as Navigator & { keyboard?: { lock?: (codes: string[]) => Promise<void> } }).keyboard;
  if (kb?.lock && document.fullscreenElement) {
    kb.lock(['KeyW', 'KeyQ', 'KeyE', 'KeyR', 'Tab']).catch(() => {});
  }
}

function unlockKeyboardShortcuts(): void {
  const kb = (navigator as Navigator & { keyboard?: { unlock?: () => void } }).keyboard;
  try { kb?.unlock?.(); } catch { /* ignore */ }
}

function updateFullscreenButton(): void {
  const btn = document.getElementById('set-fullscreen-btn');
  if (!btn) return;
  btn.textContent = document.fullscreenElement ? 'Exit Fullscreen' : 'Enter Fullscreen';
}

document.addEventListener('fullscreenchange', () => {
  updateFullscreenButton();
  if (document.fullscreenElement) lockKeyboardShortcuts();
  else unlockKeyboardShortcuts();
});

window.addEventListener('beforeunload', (e) => {
  if (!inGame || resultShown) return;
  e.preventDefault();
  e.returnValue = '';
});

function pushChatMessage(sender: string, team: Team, text: string, all: boolean): void {
  const log = $('chat-log');
  const row = document.createElement('div');
  row.className = `chat-msg ${team}`;
  const prefix = all ? '<span class="chat-all">[ALL]</span>' : '';
  const nameSpan = document.createElement('b');
  nameSpan.style.color = team === 'blue' ? '#70c0ff' : '#ff8c85';
  nameSpan.textContent = `${sender}: `;
  row.innerHTML = prefix;
  row.appendChild(nameSpan);
  row.appendChild(document.createTextNode(text));
  log.appendChild(row);
  while (log.children.length > 8) log.firstElementChild?.remove();
  setTimeout(() => { row.style.opacity = '0.35'; }, 12000);
}

input.onOpenChat = () => {
  const ci = $<HTMLInputElement>('chat-input');
  ci.classList.remove('hidden');
  ci.focus();
};

input.onEscape = () => {
  if (shopOpen) {
    toggleShop(false);
    return;
  }
  toggleSettings();
};

input.isSettingsOpen = () => settingsOpen;

$<HTMLInputElement>('chat-input').addEventListener('keydown', (e) => {
  const ci = e.currentTarget as HTMLInputElement;
  e.stopPropagation();
  if (e.key === 'Escape') {
    e.preventDefault();
    ci.value = '';
    ci.blur();
    ci.classList.add('hidden');
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    const raw = ci.value.trim();
    ci.value = '';
    ci.blur();
    ci.classList.add('hidden');
    if (!raw) return;
    if (raw.toLowerCase() === '/ff') {
      input.emit('surrender');
      return;
    }
    const isAll = raw.toLowerCase().startsWith('/all ');
    const text = isAll ? raw.slice(5).trim() : raw;
    if (!text) return;
    if (transport instanceof WebSocketRiftTransport) {
      transport.sendChat(text, isAll);
    } else {
      const meta = transport?.getMeta();
      pushChatMessage('You', meta?.team ?? selectedTeam, text, isAll);
    }
  }
});

function renderShop(): void {
  const grid = $('shop-items');
  const myTeam = transport?.getMeta().team ?? selectedTeam;
  const me = latestSnap?.champions.find((c) => c.slot === transport?.getMeta().slot);
  if (!me) return;
  const f = getTeamFountain(myTeam);
  const inFountain = !me.alive || Math.hypot(me.x - f.x, me.y - f.y) <= FOUNTAIN_SHOP_RADIUS;
  const q = shopSearchQuery.trim().toLowerCase();
  const layoutKey = JSON.stringify([me.champion, me.items, shopCat, q, inFountain]);
  const undoBtn = $<HTMLButtonElement>('shop-undo-btn');
  undoBtn.disabled = !me.canUndoShop || !inFountain;

  // A snapshot can arrive between pointer down and up. Keep the buttons
  // mounted when only the player's balance changes.
  if (layoutKey === shopLayoutKey && shopGold === me.gold) return;
  shopGold = me.gold;
  $('shop-gold').textContent = `${Math.floor(me.gold)}g`;
  if (layoutKey === shopLayoutKey) {
    shopPrices.forEach((cost, btn) => btn.classList.toggle('unaffordable', shopGold < cost));
    return;
  }
  shopLayoutKey = layoutKey;
  shopPrices.clear();
  hideTooltip();
  $('shop-note').textContent = inFountain ? 'Click item to buy · Auto-combines components · Right-click inv to sell' : 'Return to Fountain (B) to buy/sell';
  const baseList =
    shopCat === 'rec'
      ? RECOMMENDED_ITEMS[me.champion].map((id) => ITEM_BY_ID[id]!).filter(Boolean)
      : shopCat === 'all'
        ? ITEMS
        : ITEMS.filter((i) => i.category === shopCat);
  const list = q
    ? ITEMS.filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          (i.passiveDesc ?? '').toLowerCase().includes(q) ||
          Object.keys(i.stats).some((k) => k.toLowerCase().includes(q))
      )
    : baseList;

  grid.innerHTML = '';
  for (const item of list) {
    const plan = computePurchasePlan(me.items, item.id);
    const owned = !item.consumableHeal && me.items.includes(item.id) && !plan.ok && plan.reason === 'Already owned';
    const btn = document.createElement('button');
    const available = plan.ok && inFountain;
    if (available) shopPrices.set(btn, plan.cost);
    btn.className = `item-card${!available || shopGold < plan.cost ? ' unaffordable' : ''}`;

    const pctKeys = new Set(['attackSpeed', 'critChance', 'lifeSteal', 'tenacity', 'armorPenPct', 'magicPenPct']);
    const statsStr = Object.entries(item.stats)
      .map(([k, v]) => {
        if (pctKeys.has(k)) return `+${Math.round(Number(v) * 100)}% ${k.replace(/Pct$/, '').toUpperCase()}`;
        return `+${v} ${k.replace(/Flat$/, '').toUpperCase()}`;
      })
      .join(' · ');
    const discountHtml = plan.discount > 0 ? `<span class="item-discount">-${plan.discount}g</span>` : '';
    const recipeHtml = item.recipe?.length
      ? `<div class="item-recipe-row">${item.recipe
          .map((cid) => `<img class="item-recipe-mini ${me.items.includes(cid) ? 'owned' : 'missing'}" src="${itemIconUrl(cid)}" alt="" />`)
          .join('')}</div>`
      : '';
    btn.innerHTML = `
      <img class="item-card-icon" src="${itemIconUrl(item.id)}" alt="" onerror="this.style.display='none'" />
      <div class="item-card-body">
        <div class="item-title"><span>${item.name}${owned ? ' ✓' : ''}</span><span style="color:#f0d38c;">${plan.cost}g${discountHtml}</span></div>
        <div class="item-stats">${statsStr || item.passiveDesc || ''}</div>
        ${recipeHtml}
      </div>
    `;
    bindTooltip(btn, () => {
      const cantAfford = shopGold < plan.cost;
      const blocked = !available || cantAfford;
      const reason = !inFountain
        ? 'Return to Fountain (B) to buy'
        : !plan.ok
          ? plan.reason ?? 'Unavailable'
          : cantAfford
            ? `Need ${Math.ceil(plan.cost - shopGold)} more gold`
            : 'Click or Right-click to buy';
      return `<div class="tt-head"><span>${item.name}</span><span class="tt-cost">${plan.cost}g${plan.discount > 0 ? ` (-${plan.discount}g)` : ''}</span></div>
        <div class="tt-meta">${statsStr || item.tier.toUpperCase()}</div>
        <div class="tt-body">${item.passiveDesc ? `${item.passiveDesc}<br/>` : ''}<span style="color:${blocked ? '#ff9e98' : '#7ef2b0'}">${reason}</span></div>`;
    });
    const buyNow = (ev: MouseEvent) => {
      ev.preventDefault();
      input.emit('buy_item', { itemId: item.id });
    };
    btn.addEventListener('click', buyNow);
    btn.addEventListener('contextmenu', buyNow);
    grid.appendChild(btn);
  }

  // In-shop 6-slot inventory bar (right-click to sell directly without closing shop)
  const bagBar = $('shop-inv-bar');
  bagBar.innerHTML = '';
  me.items.forEach((id, idx) => {
    const slotEl = document.createElement('div');
    slotEl.className = `shop-inv-slot${id ? ' filled' : ''}`;
    if (id) {
      const sp = ITEM_BY_ID[id];
      slotEl.innerHTML = `<img src="${itemIconUrl(id)}" alt="${sp?.name ?? id}" />`;
      bindTooltip(slotEl, () => `<div class="tt-head"><span>${sp?.name ?? id}</span><span class="tt-cost">+${Math.round((sp?.cost ?? 0) * 0.7)}g</span></div><div class="tt-body">Right-click to sell</div>`);
      slotEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        input.emit('sell_item', { itemSlot: idx });
      });
    }
    bagBar.appendChild(slotEl);
  });
}

function wireTransport(t: IGameTransport): void {
  transport?.dispose();
  transport = t;
  latestSnap = null;
  resultShown = false;
  $('menu-error').classList.add('hidden');
  $('lobby-error').classList.add('hidden');
  if (t instanceof WebSocketRiftTransport) {
    t.onReconnecting = (active) => {
      if (active) {
        input.setActive(false);
        reconnectDialog.showModal();
      } else {
        reconnectDialog.close();
        input.setActive(inGame);
      }
    };
  }

  t.onChat = (msg) => {
    pushChatMessage(msg.sender, msg.team, msg.text, msg.all);
  };

  t.onMatchStarted = (meta) => {
    inGame = true;
    resultShown = false;
    shopOpen = false;
    settingsOpen = false;
    $('menu-overlay').classList.add('hidden');
    $('result-overlay').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('shop-modal').classList.add('hidden');
    $('settings-modal').classList.add('hidden');
    $('kill-feed').innerHTML = '';
    $('chat-log').innerHTML = '';
    renderer.clearVfx();
    hudChampLoaded = null;
    hudSpellsLoaded = '';
    $('status-banner').classList.add('hidden');
    input.setActive(!reconnectDialog.open);
    const f = getTeamFountain(meta.team);
    camera.centerOn(f.x, f.y);
  };

  t.onSnapshot = (snap) => {
    latestSnap = snap;
    const meta = t.getMeta();
    const me = snap.champions.find((c) => c.slot === meta.slot);

    for (const ev of snap.events) {
      if (ev.type === 'damage' && ev.amount >= 25) {
        const col = ev.damageType === 'true' ? '#ffffff' : ev.damageType === 'magic' ? '#7fe8ff' : '#ffcf7d';
        renderer.pushFloat(ev.x, ev.y - 24, `-${ev.amount}`, col);
      } else if (ev.type === 'gold' && ev.champId === me?.id) {
        renderer.pushFloat(ev.x, ev.y - 20, `+${ev.amount}g`, '#ffd866');
        audio.playGold();
      } else if (ev.type === 'cast' && ev.champId === me?.id) {
        audio.playCast(ev.ability);
      } else if (ev.type === 'vfx') {
        renderer.handleSimEvent(ev);
        if (ev.kind === 'level_up') audio.playLevelUp();
        else if (ev.kind === 'zhonya_stasis') audio.playZhonya();
        else if (ev.kind === 'locket_shield') audio.playLocket();
        else if (ev.kind === 'banshee_pop') audio.playBansheePop();
        else if (ev.kind === 'elder_execute') audio.playElderExecute();
        else if (ev.kind === 'fountain_laser') audio.playFountainLaser();
      } else if (ev.type === 'beam_fire') {
        renderer.handleSimEvent(ev);
        audio.playCast('r');
      } else if (ev.type === 'kill_champ') {
        const kName = CHAMPION_SPECS[ev.killerChamp].name;
        const vName = CHAMPION_SPECS[ev.victimChamp].name;
        const bounty = ev.bountyGold ?? 0;
        const tag = ev.firstBlood
          ? 'FIRST BLOOD!'
          : bounty > 0
            ? `SHUTDOWN! (+${bounty}g)`
            : ev.multiKill >= 2
              ? ['', '', 'DOUBLE KILL!', 'TRIPLE KILL!', 'QUADRA KILL!', 'PENTAKILL!'][Math.min(5, ev.multiKill)]!
              : `${kName} slain ${vName}`;
        showAnnouncer(tag);
        pushKillFeed(bounty > 0 ? `${kName} → ${vName} (+${bounty}g)` : `${kName} → ${vName}`, ev.killerChamp, ev.victimChamp);
        audio.playKill();
      } else if (ev.type === 'objective') {
        const label = ev.kind.toUpperCase();
        showAnnouncer(`${ev.team.toUpperCase()} ${label} SLAIN!`);
        pushKillFeed(`${ev.team.toUpperCase()} took ${label}`);
      } else if (ev.type === 'ping') {
        audio.playPing(ev.pingKind);
      } else if (ev.type === 'turret_aggro' && ev.targetId === me?.id) {
        audio.playAggro();
      }
    }

    updateHud(snap, meta.slot, meta.team);
    if (shopOpen) renderShop();
    if (input.tabHeld) renderScoreboard(snap);
    $('scoreboard-modal').classList.toggle('hidden', !input.tabHeld);

    if (snap.matchResult !== 'ongoing' && !resultShown) {
      resultShown = true;
      inGame = false;
      toggleShop(false);
      toggleSettings(false);
      input.setActive(false);
      const win = (snap.matchResult === 'blue_win' && meta.team === 'blue') || (snap.matchResult === 'red_win' && meta.team === 'red');
      $('result-title').textContent = win ? 'VICTORY' : 'DEFEAT';
      $('result-title').classList.toggle('defeat', !win);
      $('res-time').textContent = formatClock(snap.tick);
      $('res-kda').textContent = `${me?.kills ?? 0}/${me?.deaths ?? 0}/${me?.assists ?? 0}`;
      $('res-cs').textContent = String(me?.cs ?? 0);
      $('res-score').textContent = `${snap.blueKills} - ${snap.redKills}`;
      renderResultScoreboard(snap);
      $('result-overlay').classList.remove('hidden');
      audio.playEnd(win);
    }
  };

  t.onRoomState = (room) => renderLobby(room);
  t.onPlayerStatus = (st) => {
    const el = $('status-banner');
    if (st.connected) el.classList.add('hidden');
    else {
      el.textContent = st.botTakeover
        ? `Player slot ${st.slot} disconnected — Bot took over`
        : `Player slot ${st.slot} disconnected (${st.graceSecondsLeft}s grace)`;
      el.classList.remove('hidden');
    }
  };
  t.onError = (msg) => {
    if (reconnectDialog.open) returnToMenu();
    const el = $('lobby-panel').classList.contains('hidden') ? $('menu-error') : $('lobby-error');
    el.textContent = msg;
    el.classList.remove('hidden');
  };
}

function updateHud(snap: RiftSnapshot, mySlot: number, _myTeam: Team): void {
  $('hud-blue-kills').textContent = String(snap.blueKills);
  $('hud-red-kills').textContent = String(snap.redKills);
  $('hud-clock').textContent = formatClock(snap.tick);
  $('hud-blue-drake').textContent = `B Drk: ${snap.blueDragons}`;
  $('hud-red-drake').textContent = `R Drk: ${snap.redDragons}`;
  const baron = $('hud-baron-badge');
  baron.classList.toggle('hidden', snap.blueBaronTicks <= 0 && snap.redBaronTicks <= 0);
  $('practice-panel').classList.toggle('hidden', !snap.practiceMode);
  if (snap.practiceMode) {
    $('prac-minions-btn').textContent = `Minions: ${snap.wavesEnabled ? 'ON' : 'OFF'}`;
  }
  if (announcerUntil > 0 && performance.now() > announcerUntil) {
    $('announcer').classList.add('hidden');
    announcerUntil = 0;
  }

  const me = snap.champions.find((c) => c.slot === mySlot);
  if (!me) return;
  const spec = CHAMPION_SPECS[me.champion];
  $('hud-kda').textContent = `${me.kills}/${me.deaths}/${me.assists}`;
  $('hud-cs').textContent = `${me.cs} CS`;
  if (hudChampLoaded !== me.champion) {
    hudChampLoaded = me.champion;
    ($<HTMLImageElement>('hud-avatar-img')).src = champAvatarUrl(me.champion);
    ($<HTMLImageElement>('hud-passive-img')).src = skillIconUrl(me.champion, 'p');
    $('hud-passive').title = `${spec.passiveName}: ${spec.passiveShort}`;
    for (const key of ['q', 'w', 'e', 'r'] as AbilityKey[]) {
      ($<HTMLImageElement>(`icon-${key}`)).src = skillIconUrl(me.champion, key);
      $(`slot-${key}`).title = `${spec.abilities[key].name}: ${spec.abilities[key].short}`;
    }
  }
  $('hud-level').textContent = String(me.level);

  const total = Math.max(me.maxHp, me.hp + me.shield);
  $('hud-hp-fill').style.width = `${(me.hp / total) * 100}%`;
  $('hud-shield-fill').style.left = `${(me.hp / total) * 100}%`;
  $('hud-shield-fill').style.width = `${(me.shield / total) * 100}%`;
  $('hud-hp-text').textContent = me.shield > 0 ? `${me.hp} (+${me.shield}) / ${me.maxHp}` : `${me.hp} / ${me.maxHp}`;

  const resWrap = $('hud-res-wrap');
  if (me.resourceType === 'none') {
    resWrap.classList.add('hidden');
  } else {
    resWrap.classList.remove('hidden');
    $('hud-res-fill').style.width = `${(me.resource / Math.max(1, me.maxResource)) * 100}%`;
    $('hud-res-fill').classList.toggle('energy', me.resourceType === 'energy');
    $('hud-res-text').textContent = `${Math.floor(me.resource)} / ${me.maxResource}`;
  }

  for (const key of ['q', 'w', 'e', 'r'] as AbilityKey[]) {
    const slotEl = $(`slot-${key}`);
    const rank = me.ranks[key];
    const cost = rank > 0 ? (spec.abilities[key].costs[Math.min(rank - 1, spec.abilities[key].costs.length - 1)] ?? 0) : 0;
    slotEl.classList.toggle('unranked', rank <= 0);
    slotEl.classList.toggle('oom', me.resourceType !== 'none' && rank > 0 && me.resource < cost);
    slotEl.classList.toggle(
      'active-recast',
      (key === 'q' && (me.leeQMarkActive || me.threshQRecast || me.yasuoQ3Ready || me.jinxFishbones)) ||
        (key === 'r' && me.ahriRCharges > 0) ||
        (key === 'e' && me.luxEActive)
    );
    const cd = me.cd[key];
    const cdEl = $(`cd-${key}`);
    if (cd > 0) {
      cdEl.textContent = (cd / TICK_RATE).toFixed(cd > 30 ? 0 : 1);
      cdEl.classList.remove('hidden');
    } else {
      cdEl.classList.add('hidden');
    }
    const maxR = key === 'r' ? 3 : 5;
    const pips = $(`pips-${key}`);
    pips.innerHTML = Array.from({ length: maxR }, (_, i) => `<div class="pip${i < rank ? ' on' : ''}"></div>`).join('');
    const lvlBtn = document.querySelector(`.lvlup-btn[data-lvl="${key}"]`) as HTMLButtonElement;
    const canLvl =
      me.skillPoints > 0 &&
      (key === 'r' ? me.ranks.r < (me.level >= 16 ? 3 : me.level >= 11 ? 2 : me.level >= 6 ? 1 : 0) : me.ranks[key] < Math.min(5, Math.ceil(me.level / 2)));
    lvlBtn.classList.toggle('hidden', !canLvl);
  }

  // XP progress bar
  const xpCur = LEVEL_XP[me.level] ?? 0;
  const xpNext = LEVEL_XP[me.level + 1] ?? xpCur;
  const xpPct = me.level >= 18 || xpNext <= xpCur ? 100 : Math.max(0, Math.min(100, ((me.xp - xpCur) / (xpNext - xpCur)) * 100));
  $('hud-xp-fill').style.width = `${xpPct}%`;

  // Death grayscale canvas tint
  canvas.classList.toggle('dead-canvas', !me.alive);

  // Subtle golden pulse on Shop button when in Fountain and able to buy next recommended item
  const fPt = getTeamFountain(me.team);
  const inFountain = !me.alive || Math.hypot(me.x - fPt.x, me.y - fPt.y) <= FOUNTAIN_SHOP_RADIUS;
  const canBuyRec =
    inFountain &&
    RECOMMENDED_ITEMS[me.champion].some((id) => {
      const p = computePurchasePlan(me.items, id);
      return p.ok && me.gold >= p.cost;
    });
  $('open-shop-btn').classList.toggle('can-buy', canBuyRec);

  // Active Buffs Bar (signature-throttled so hover tooltips stay steady)
  const buffs: Array<{ label: string; cls: string; tip: string }> = [];
  if (me.blueBuff) buffs.push({ label: 'BLU', cls: '', tip: 'Crest of Insight: Mana regen & Ability Haste' });
  if (me.redBuff) buffs.push({ label: 'RED', cls: 'debuff', tip: 'Crest of Cinders: Slow & True Damage burn on hit' });
  if (me.baronBuff) buffs.push({ label: 'BAR', cls: 'epic', tip: 'Hand of Baron: Bonus AD/AP, Empowered Recall & Minion Aura' });
  if (me.elderBuff) buffs.push({ label: 'ELD', cls: 'gold', tip: 'Aspect of the Dragon: Executes enemies below 20% HP' });
  if (me.gaReady) buffs.push({ label: 'GA', cls: 'gold', tip: 'Guardian Angel ready: Revives at 50% HP on lethal hit' });
  if (me.bansheeReady) buffs.push({ label: 'BV', cls: 'epic', tip: "Banshee's Veil ready: Blocks next enemy ability" });
  if (me.spellbladeReady) buffs.push({ label: 'SB', cls: 'gold', tip: 'Spellblade ready: Next basic attack deals bonus damage' });
  if (me.rfcReady) buffs.push({ label: 'RFC', cls: 'gold', tip: 'Rapid Firecannon Energized: +135 range & +60 magic dmg' });
  if (me.dariusMight) buffs.push({ label: 'MGT', cls: 'debuff', tip: 'Noxian Might: Bonus AD & instant 5 bleed stacks' });
  if (me.jinxExcited) buffs.push({ label: 'EXC', cls: 'gold', tip: 'Get Excited!: Massive MS & AS burst' });
  if (me.yasuoQ3Ready) buffs.push({ label: 'Q3', cls: '', tip: 'Gathering Storm: Next Q fires a knockup tornado' });
  if (me.threshSouls > 0) buffs.push({ label: `S:${me.threshSouls}`, cls: '', tip: `Damnation: ${me.threshSouls} Souls collected (+Armor & +AP)` });
  if (me.ignited) buffs.push({ label: 'IGN', cls: 'debuff', tip: 'Ignited: True Damage DoT & -40% healing' });
  if (me.exhausted) buffs.push({ label: 'EXH', cls: 'debuff', tip: 'Exhausted: Slowed & -35% damage dealt' });
  if (me.ghosting) buffs.push({ label: 'GHO', cls: '', tip: 'Ghosting: Walk through units. Terrain and skillshots still apply.' });
  if (me.homeguard) buffs.push({ label: 'HG', cls: 'gold', tip: 'Homeguard: +42% Movement Speed leaving Fountain' });
  const buffSig = buffs.map((b) => b.label).join('|');
  if (buffSig !== lastBuffSig) {
    lastBuffSig = buffSig;
    const host = $('hud-buffs');
    host.innerHTML = '';
    for (const b of buffs) {
      const el = document.createElement('div');
      el.className = `buff-badge ${b.cls}`;
      el.textContent = b.label;
      bindTooltip(el, () => `<div class="tt-head">${b.label}</div><div class="tt-body">${b.tip}</div>`);
      host.appendChild(el);
    }
  }

  // Allied Team Portraits Strip (above minimap — click ally to snap camera!)
  const allies = snap.champions.filter((c) => c.team === me.team && c.slot !== me.slot);
  const allySig = allies
    .map((a) => `${a.id}:${a.alive ? 1 : Math.ceil((a.respawnTick - snap.tick) / TICK_RATE)}:${Math.round((a.hp / Math.max(1, a.maxHp)) * 20)}:${a.ranks.r > 0 && a.cd.r === 0 ? 1 : 0}`)
    .join('|');
  if (allySig !== lastAllySig) {
    lastAllySig = allySig;
    const strip = $('ally-strip');
    strip.innerHTML = '';
    for (const a of allies) {
      const card = document.createElement('div');
      card.className = 'ally-card';
      card.title = `${CHAMPION_SPECS[a.champion].name} — Click to view`;
      const ultReady = a.ranks.r > 0 && a.cd.r === 0;
      const respSec = a.alive ? 0 : Math.max(0, Math.ceil((a.respawnTick - snap.tick) / TICK_RATE));
      const hpPct = a.alive ? Math.round((a.hp / Math.max(1, a.maxHp)) * 100) : 0;
      card.innerHTML = `
        <img class="ally-pic${a.alive ? '' : ' dead'}" src="${champAvatarUrl(a.champion)}" alt="" />
        <div class="ally-ult${ultReady ? ' ready' : ''}"></div>
        ${respSec > 0 ? `<div class="ally-respawn">${respSec}</div>` : ''}
        <div class="ally-hp-bg"><div class="ally-hp-fill" style="width:${hpPct}%;"></div></div>
      `;
      card.addEventListener('click', () => {
        const live = latestSnap?.champions.find((c) => c.id === a.id);
        if (live) camera.centerOn(live.x, live.y);
      });
      strip.appendChild(card);
    }
  }

  // Target Inspector Frame (left-click any unit)
  const tf = $('target-frame');
  const selId = input.selectedTargetId;
  if (selId === null) {
    if (lastTargetSig !== '') {
      lastTargetSig = '';
      tf.classList.add('hidden');
    }
  } else {
    const tc = snap.champions.find((c) => c.id === selId && c.alive);
    const tm = !tc ? snap.monsters.find((m) => m.id === selId && m.alive) : undefined;
    const ts = !tc && !tm ? snap.structures.find((s) => s.id === selId && s.alive) : undefined;
    const tmn = !tc && !tm && !ts ? snap.minions.find((m) => m.id === selId && m.alive) : undefined;
    const sig = tc
      ? `c:${tc.id}:${tc.hp}:${tc.level}:${tc.items.join(',')}`
      : tm
        ? `m:${tm.id}:${tm.hp}`
        : ts
          ? `s:${ts.id}:${ts.hp}`
          : tmn
            ? `mn:${tmn.id}:${tmn.hp}`
            : '';
    if (!sig) {
      input.selectedTargetId = null;
      lastTargetSig = '';
      tf.classList.add('hidden');
    } else if (sig !== lastTargetSig) {
      lastTargetSig = sig;
      tf.classList.remove('hidden');
      if (tc) {
        const itemsHtml = tc.items
          .filter(Boolean)
          .map((id) => `<img class="tf-item" src="${itemIconUrl(id!)}" alt="" />`)
          .join('');
        tf.innerHTML = `
          <div class="tf-head">
            <img class="tf-avatar" src="${champAvatarUrl(tc.champion)}" alt="" />
            <div><b>Lv${tc.level} ${CHAMPION_SPECS[tc.champion].name}</b><div class="tf-stats">${tc.hp} / ${tc.maxHp} HP</div></div>
          </div>
          <div class="tf-stats">AD ${tc.stats.ad} · AP ${tc.stats.ap} · ARM ${tc.stats.armor} · MR ${tc.stats.mr}</div>
          ${itemsHtml ? `<div class="tf-items">${itemsHtml}</div>` : ''}
        `;
      } else if (tm) {
        tf.innerHTML = `<b>${tm.isElder ? 'Elder Dragon' : tm.campKind.replace('_', ' ').toUpperCase()}</b><div class="tf-stats">${tm.hp} / ${tm.maxHp} HP</div>`;
      } else if (ts) {
        tf.innerHTML = `<b>${ts.team.toUpperCase()} ${ts.structureKind.toUpperCase()}</b><div class="tf-stats">${ts.hp} / ${ts.maxHp} HP${ts.plates ? ` · ${ts.plates} Plates` : ''}</div>`;
      } else if (tmn) {
        tf.innerHTML = `<b>${tmn.team.toUpperCase()} ${tmn.minionKind.toUpperCase()}</b><div class="tf-stats">${tmn.hp} / ${tmn.maxHp} HP</div>`;
      }
    }
  }

  const spellKey = `${me.spellD}:${me.spellF}`;
  if (hudSpellsLoaded !== spellKey) {
    hudSpellsLoaded = spellKey;
    ($<HTMLImageElement>('icon-d')).src = summonerIconUrl(me.spellD);
    ($<HTMLImageElement>('icon-f')).src = summonerIconUrl(me.spellF);
    $('slot-d').title = me.spellD.toUpperCase();
    $('slot-f').title = me.spellF.toUpperCase();
  }
  for (const sk of ['d', 'f', 'ward'] as const) {
    const el = $(`cd-${sk}`);
    if (me.cd[sk] > 0) { el.textContent = String(Math.ceil(me.cd[sk] / TICK_RATE)); el.classList.remove('hidden'); }
    else el.classList.add('hidden');
  }

  const inv = $('inv-grid');
  me.items.forEach((id, idx) => {
    const previous = inv.children[idx] as HTMLElement | undefined;
    const seconds = Math.ceil((id === 'zhonyas' ? me.zhonyaCd : id === 'locket' ? me.locketCd : 0) / TICK_RATE);
    if (previous && previous.dataset.item === (id ?? '')) {
      const mask = previous.querySelector('.cd-mask');
      const label = seconds > 0 ? String(seconds) : '';
      if (mask && mask.textContent !== label) mask.textContent = label;
      mask?.classList.toggle('hidden', !label);
      return;
    }
    const cell = document.createElement('div');
    cell.dataset.item = id ?? '';
    cell.className = `inv-slot${id ? ' filled' : ''}`;
    const keyTag = `<span class="inv-key">${idx + 1}</span>`;
    if (id) {
      const spec = ITEM_BY_ID[id];
      const itemName = spec?.name ?? id;
      const cdHtml = id === 'zhonyas' || id === 'locket'
        ? `<div class="cd-mask${seconds > 0 ? '' : ' hidden'}">${seconds || ''}</div>`
        : '';
      cell.innerHTML = `${keyTag}<img class="inv-icon" src="${itemIconUrl(id)}" alt="${itemName}" onerror="this.remove();" />${cdHtml}`;
      cell.title = `${itemName}${spec?.activeEffect ? ` [${idx + 1} Use]` : ''} (Right-click in fountain to sell)`;
      cell.addEventListener('click', () => {
        if (spec?.activeEffect) input.emit('use_item', { itemSlot: idx, x: input.mouseWorldX, y: input.mouseWorldY });
      });
    } else {
      cell.innerHTML = keyTag;
      cell.title = 'Empty slot';
    }
    cell.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (id) input.emit('sell_item', { itemSlot: idx });
    });
    if (previous) previous.replaceWith(cell);
    else inv.appendChild(cell);
  });

  $('hud-gold').textContent = `${Math.floor(me.gold)}g`;
  $('hud-stats').textContent = `AD ${me.stats.ad} · AP ${me.stats.ap} · ARM ${me.stats.armor} · MR ${me.stats.mr} · MS ${Math.round(me.stats.moveSpeed)}`;

  const resp = $('respawn-banner');
  if (!me.alive) {
    $('respawn-sec').textContent = String(Math.max(0, Math.ceil((me.respawnTick - snap.tick) / TICK_RATE)));
    resp.classList.remove('hidden');
  } else {
    resp.classList.add('hidden');
  }
}

function renderResultScoreboard(snap: RiftSnapshot): void {
  const host = $('result-scoreboard');
  const maxDmg = Math.max(100, ...snap.champions.map((c) => c.damageDealt ?? 0));
  const buildCol = (team: Team) => {
    const col = team === 'blue' ? '#46a8f5' : '#eb5e55';
    return `<div>${snap.champions
      .filter((c) => c.team === team)
      .map((c) => {
        const dmg = c.damageDealt ?? 0;
        const pct = Math.min(100, Math.round((dmg / maxDmg) * 100));
        const itemsHtml = c.items
          .filter(Boolean)
          .map((id) => `<img class="rsb-item" src="${itemIconUrl(id!)}" title="${ITEM_BY_ID[id!]?.name ?? id}" alt="" />`)
          .join('');
        return `<div class="rsb-row">
          <div class="rsb-top">
            <span class="sb-row-left"><img class="mini-avatar" src="${champAvatarUrl(c.champion)}" alt="" /><b>Lv${c.level} ${CHAMPION_SPECS[c.champion].name}</b></span>
            <span>${c.kills}/${c.deaths}/${c.assists} · ${c.cs} CS · ${Math.floor(c.gold)}g</span>
          </div>
          <div class="rsb-items">${itemsHtml}</div>
          <div class="rsb-dmg-bg" title="Damage to Champions: ${dmg}"><div class="rsb-dmg-fill" style="width:${pct}%;background:${col};"></div></div>
          <div style="font-size:9.5px;color:#93a7b8;text-align:right;">${dmg.toLocaleString()} dmg</div>
        </div>`;
      })
      .join('')}</div>`;
  };
  host.innerHTML = buildCol('blue') + buildCol('red');
}

function renderScoreboard(snap: RiftSnapshot): void {
  $('sb-score').textContent = `${snap.blueKills} — ${snap.redKills}`;
  const objEl = $('sb-objectives');
  const fmtTimer = (targetTick?: number) => {
    if (!targetTick || targetTick <= snap.tick) return 'ALIVE';
    return formatClock(targetTick - snap.tick);
  };
  const blueDrakes = (snap.blueDragonElements ?? [])
    .map((el) => `<span class="drake-pip ${el}">${el.slice(0, 3)}</span>`)
    .join('') || '<span style="color:#6d8090">No Drakes</span>';
  const redDrakes = (snap.redDragonElements ?? [])
    .map((el) => `<span class="drake-pip ${el}">${el.slice(0, 3)}</span>`)
    .join('') || '<span style="color:#6d8090">No Drakes</span>';
  const nextEl = snap.nextDragonElement ?? 'infernal';
  objEl.innerHTML = `
    <div>${blueDrakes}</div>
    <div style="text-align:center;">
      <span class="drake-pip ${nextEl}">${nextEl}</span> ${fmtTimer(snap.dragonRespawnTick)}
      &nbsp;·&nbsp; <span style="color:#c88eff">BARON</span> ${fmtTimer(snap.baronRespawnTick)}
    </div>
    <div>${redDrakes}</div>
  `;
  const renderSide = (team: Team, elId: string) => {
    const el = $(elId);
    el.innerHTML = '';
    for (const c of snap.champions.filter((x) => x.team === team)) {
      const row = document.createElement('div');
      row.className = 'sb-row';
      row.innerHTML = `<span class="sb-row-left"><img class="mini-avatar" src="${champAvatarUrl(c.champion)}" alt="" /><span><b>Lv${c.level} ${CHAMPION_SPECS[c.champion].name}</b> (${c.role.toUpperCase()})</span></span><span>${c.kills}/${c.deaths}/${c.assists} · ${c.cs} CS</span>`;
      el.appendChild(row);
    }
  };
  renderSide('blue', 'sb-blue');
  renderSide('red', 'sb-red');
}

function renderLobby(room: RoomStateInfo): void {
  $('setup-panel').classList.add('hidden');
  $('lobby-panel').classList.remove('hidden');
  $('lobby-code').textContent = room.roomCode;
  const mySlot = transport?.getMeta().slot;
  const me = mySlot !== undefined ? room.slots[mySlot] : undefined;
  if (me) {
    $<HTMLSelectElement>('lobby-team-select').value = me.team;
    $<HTMLSelectElement>('lobby-champ-select').value = me.champion;
    $<HTMLSelectElement>('lobby-d-select').value = me.spellD;
    $<HTMLSelectElement>('lobby-f-select').value = me.spellF;
    lobbyReady = Boolean(me.ready);
    $('lobby-ready-btn').textContent = lobbyReady ? 'Unready' : 'Ready';
  }
  if (room.botDifficulty) {
    $<HTMLSelectElement>('lobby-diff-select').value = room.botDifficulty;
  }
  const humans = room.slots.filter((s) => !s.isBot);
  const readyHumans = humans.filter((s) => s.ready).length;
  $('lobby-ready-count').textContent = `Ready: ${readyHumans}/${humans.length || 1}`;
  const blueEl = $('lobby-blue');
  const redEl = $('lobby-red');
  blueEl.innerHTML = '';
  redEl.innerHTML = '';
  for (const s of room.slots) {
    const row = document.createElement('div');
    row.className = 'lobby-slot';
    const dImg = `<img class="mini-avatar" style="width:16px;height:16px;border-radius:3px;" src="${summonerIconUrl(s.spellD)}" title="${SUMMONER_SPELLS[s.spellD].name}" />`;
    const fImg = `<img class="mini-avatar" style="width:16px;height:16px;border-radius:3px;" src="${summonerIconUrl(s.spellF)}" title="${SUMMONER_SPELLS[s.spellF].name}" />`;
    const badge = s.isBot
      ? ''
      : s.ready
        ? '<span class="ready-badge">READY</span>'
        : '<span class="not-ready-badge">...</span>';
    row.innerHTML = `<span class="sb-row-left"><img class="mini-avatar" src="${champAvatarUrl(s.champion)}" alt="" /><span><b>${CHAMPION_SPECS[s.champion].name}</b> (${s.role.toUpperCase()})</span> ${dImg}${fImg}</span><span style="color:#93a7b8;"></span>`;
    const right = row.lastElementChild!;
    right.textContent = s.isBot ? 'Bot' : s.playerName;
    if (badge) right.insertAdjacentHTML('beforeend', badge);
    (s.team === 'blue' ? blueEl : redEl).appendChild(row);
  }
}

// UI event bindings
document.querySelectorAll('.lvlup-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    input.emit('level_up', { ability: (btn as HTMLElement).dataset.lvl as AbilityKey });
  });
});

$('open-shop-btn').addEventListener('click', () => toggleShop());
$('close-shop-btn').addEventListener('click', () => toggleShop(false));
$('shop-undo-btn').addEventListener('click', () => input.emit('undo_shop'));
$<HTMLInputElement>('shop-search').addEventListener('input', (e) => {
  shopSearchQuery = (e.target as HTMLInputElement).value;
  if (shopOpen) renderShop();
});
$<HTMLInputElement>('shop-search').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Escape') {
    e.preventDefault();
    toggleShop(false);
  }
});

// Wire rich Hextech tooltips & click-to-cast on HUD skill/summoner/XP slots
bindTooltip($('hud-passive'), () => {
  const me = latestSnap?.champions.find((c) => c.slot === transport?.getMeta().slot);
  if (!me) return null;
  const sp = CHAMPION_SPECS[me.champion];
  return `<div class="tt-head"><span>${sp.passiveName}</span><span class="tt-meta">PASSIVE</span></div><div class="tt-body">${sp.passiveShort}</div>`;
});
for (const key of ['q', 'w', 'e', 'r'] as AbilityKey[]) {
  const slotEl = $(`slot-${key}`);
  bindTooltip(slotEl, () => {
    const me = latestSnap?.champions.find((c) => c.slot === transport?.getMeta().slot);
    if (!me) return null;
    const ab = CHAMPION_SPECS[me.champion].abilities[key];
    const r = Math.max(1, me.ranks[key]);
    const cd = ab.cooldowns[Math.min(r - 1, ab.cooldowns.length - 1)] ?? 0;
    const cost = ab.costs[Math.min(r - 1, ab.costs.length - 1)] ?? 0;
    return `<div class="tt-head"><span>${ab.name}</span><span class="tt-cost">${key.toUpperCase()}</span></div>
      <div class="tt-meta">CD: ${cd}s · Cost: ${cost} · Range: ${ab.range || 'Self'}</div>
      <div class="tt-body">${ab.short}</div>`;
  });
  slotEl.addEventListener('click', () => {
    input.emit(`cast_${key}` as 'cast_q', { x: input.mouseWorldX, y: input.mouseWorldY });
  });
}
for (const sk of ['d', 'f'] as const) {
  const el = $(`slot-${sk}`);
  bindTooltip(el, () => {
    const me = latestSnap?.champions.find((c) => c.slot === transport?.getMeta().slot);
    if (!me) return null;
    const id = sk === 'd' ? me.spellD : me.spellF;
    const sp = SUMMONER_SPELLS[id];
    return `<div class="tt-head"><span>${sp.name}</span><span class="tt-cost">${sk.toUpperCase()}</span></div>
      <div class="tt-meta">CD: ${sp.cooldownTicks / TICK_RATE}s</div>`;
  });
  el.addEventListener('click', () => input.emit(sk === 'd' ? 'cast_d' : 'cast_f', { x: input.mouseWorldX, y: input.mouseWorldY }));
}
$('slot-ward').addEventListener('click', () => input.emit('ward', { x: input.mouseWorldX, y: input.mouseWorldY }));
$('slot-recall').addEventListener('click', () => input.emit('recall'));
bindTooltip($('hud-xp-wrap'), () => {
  const me = latestSnap?.champions.find((c) => c.slot === transport?.getMeta().slot);
  if (!me) return null;
  const next = LEVEL_XP[me.level + 1];
  return `<div class="tt-head">Level ${me.level}</div><div class="tt-body">${next ? `XP: ${Math.floor(me.xp)} / ${next}` : 'Max Level (18)'}</div>`;
});
document.querySelectorAll('#diff-select .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#diff-select .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedDifficulty = (btn as HTMLElement).dataset.diff as BotDifficulty;
    savePrefs();
  });
});
document.querySelectorAll('#shop-tabs .tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#shop-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    shopCat = (btn as HTMLElement).dataset.cat!;
    renderShop();
  });
});

document.querySelectorAll('#mode-select .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#mode-select .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    mode = (btn as HTMLElement).dataset.mode as 'solo' | 'practice' | 'mp';
    $('solo-actions').classList.toggle('hidden', mode === 'mp');
    $('play-solo-btn').textContent = mode === 'practice' ? 'LAUNCH PRACTICE TOOL' : 'PLAY 5V5 MATCH';
    $('mp-actions').classList.toggle('hidden', mode !== 'mp');
    $('mp-name-wrap').classList.toggle('hidden', mode !== 'mp');
  });
});

document.querySelectorAll('#team-select .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#team-select .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedTeam = (btn as HTMLElement).dataset.team as Team;
    savePrefs();
  });
});

const setCast = (cm: CastMode) => {
  input.castMode = cm;
  input.indicatorAbility = null;
  document.querySelectorAll('#cast-select .seg-btn').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.cast === cm || (cm === 'quick_indicator' && (b as HTMLElement).dataset.cast === 'indicator')));
  $('hud-cast-btn').textContent = cm === 'quick' ? 'Quick' : cm === 'quick_indicator' ? 'Q+Ind' : 'Norm';
  $<HTMLSelectElement>('set-cast-select').value = cm;
  savePrefs();
};
document.querySelectorAll('#cast-select .seg-btn').forEach((btn) =>
  btn.addEventListener('click', () => {
    const raw = (btn as HTMLElement).dataset.cast;
    setCast(raw === 'indicator' ? 'quick_indicator' : 'quick');
  })
);
$('hud-cast-btn').addEventListener('click', () =>
  setCast(input.castMode === 'quick' ? 'quick_indicator' : input.castMode === 'quick_indicator' ? 'normal' : 'quick')
);
$('hud-settings-btn').addEventListener('click', () => toggleSettings());
$('close-settings-btn').addEventListener('click', () => toggleSettings(false));
$('set-fullscreen-btn').addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      lockKeyboardShortcuts();
    } else {
      await document.exitFullscreen();
    }
  } catch {
    // Fullscreen can be blocked by browser policy
  }
  updateFullscreenButton();
});
$<HTMLSelectElement>('set-cast-select').addEventListener('change', (e) => setCast((e.target as HTMLSelectElement).value as CastMode));
$<HTMLInputElement>('set-vol-range').addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  audio.volume = Math.max(0, Math.min(1, v / 100));
  $('set-vol-pct').textContent = `${v}%`;
});
$<HTMLInputElement>('set-wasd-check').addEventListener('change', (e) => {
  input.wasdPan = (e.target as HTMLInputElement).checked;
});
$('surrender-btn').addEventListener('click', () => {
  toggleSettings(false);
  input.emit('surrender');
});
document.querySelectorAll('.touch-bar button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const t = (btn as HTMLElement).dataset.touch;
    if (t === 'shop') toggleShop();
    else if (t === 'b') input.emit('recall');
    else if (t === 'q' || t === 'w' || t === 'e' || t === 'r' || t === 'd' || t === 'f') {
      input.emit(`cast_${t}` as 'cast_q', { x: input.mouseWorldX, y: input.mouseWorldY });
    }
  });
});
$('hud-lock-btn').addEventListener('click', () => { camera.locked = !camera.locked; $('hud-lock-btn').textContent = camera.locked ? 'Cam: Lock' : 'Cam: Free'; });
$('hud-mute-btn').addEventListener('click', () => { audio.muted = !audio.muted; $('hud-mute-btn').textContent = audio.muted ? 'Muted' : 'SFX'; savePrefs(); });

$('play-solo-btn').addEventListener('click', () => {
  const local = new LocalRiftTransport(
    selectedTeam,
    selectedChamp,
    Date.now() & 0xfffffff,
    selectedSpellD,
    selectedSpellF,
    mode === 'practice',
    selectedDifficulty
  );
  wireTransport(local);
  local.start();
});

$('create-room-btn').addEventListener('click', () => {
  const name = ($<HTMLInputElement>('player-name-input')).value.trim() || 'Summoner';
  const ws = new WebSocketRiftTransport();
  wireTransport(ws);
  ws.createRoom(selectedTeam, selectedChamp, name, selectedSpellD, selectedSpellF, selectedDifficulty);
});

$('join-room-btn').addEventListener('click', () => {
  const code = ($<HTMLInputElement>('room-code-input')).value.trim();
  const name = ($<HTMLInputElement>('player-name-input')).value.trim() || 'Summoner';
  if (!code) { $('menu-error').textContent = 'Enter room code'; $('menu-error').classList.remove('hidden'); return; }
  const ws = new WebSocketRiftTransport();
  wireTransport(ws);
  ws.joinRoom(code, selectedTeam, selectedChamp, name, selectedSpellD, selectedSpellF);
});

// Live Lobby Slot Updates
$<HTMLSelectElement>('lobby-team-select').addEventListener('change', (e) => {
  if (transport instanceof WebSocketRiftTransport) transport.updateSlot({ team: (e.target as HTMLSelectElement).value as Team });
});
$<HTMLSelectElement>('lobby-champ-select').addEventListener('change', (e) => {
  if (transport instanceof WebSocketRiftTransport) transport.updateSlot({ champion: (e.target as HTMLSelectElement).value as ChampionId });
});
$<HTMLSelectElement>('lobby-d-select').addEventListener('change', (e) => {
  if (transport instanceof WebSocketRiftTransport) transport.updateSlot({ spellD: (e.target as HTMLSelectElement).value as SummonerSpellId });
});
$<HTMLSelectElement>('lobby-f-select').addEventListener('change', (e) => {
  if (transport instanceof WebSocketRiftTransport) transport.updateSlot({ spellF: (e.target as HTMLSelectElement).value as SummonerSpellId });
});
$<HTMLSelectElement>('lobby-diff-select').addEventListener('change', (e) => {
  const diff = (e.target as HTMLSelectElement).value as BotDifficulty;
  selectedDifficulty = diff;
  if (transport instanceof WebSocketRiftTransport) transport.setDifficulty(diff);
});
$('lobby-ready-btn').addEventListener('click', () => {
  lobbyReady = !lobbyReady;
  if (transport instanceof WebSocketRiftTransport) transport.setReady(lobbyReady);
});

// Practice Tool Controls
$('prac-collapse-btn').addEventListener('click', () => {
  const body = $('practice-body');
  const hidden = body.classList.toggle('hidden');
  $('prac-collapse-btn').textContent = hidden ? '+' : '–';
});
$('prac-gold-btn').addEventListener('click', () => input.emit('practice_gold'));
$('prac-level-btn').addEventListener('click', () => input.emit('practice_level'));
$('prac-refresh-btn').addEventListener('click', () => input.emit('practice_refresh'));
$('prac-dummy-btn').addEventListener('click', () => {
  const me = latestSnap?.champions.find((c) => c.slot === transport?.getMeta().slot);
  if (me) input.emit('practice_dummy', { x: me.x + me.facingX * 260, y: me.y + me.facingY * 260 });
});
$('prac-minions-btn').addEventListener('click', () => input.emit('practice_toggle_minions'));
$('prac-mid-btn').addEventListener('click', () => input.emit('practice_teleport', { x: 4000, y: 4000 }));

const flashCopied = (btnId: string, text: string) => {
  void navigator.clipboard?.writeText(text);
  const b = $(btnId);
  const orig = b.textContent;
  b.textContent = 'Copied!';
  setTimeout(() => { b.textContent = orig; }, 1400);
};
$('copy-code-btn').addEventListener('click', () => flashCopied('copy-code-btn', $('lobby-code').textContent ?? ''));
$('copy-link-btn').addEventListener('click', () => {
  const code = $('lobby-code').textContent?.trim() ?? '';
  flashCopied('copy-link-btn', `${location.origin}/?room=${encodeURIComponent(code)}`);
});

// Save preferences when user changes settings
$<HTMLInputElement>('set-vol-range').addEventListener('change', savePrefs);
$<HTMLInputElement>('set-wasd-check').addEventListener('change', savePrefs);
$<HTMLInputElement>('player-name-input').addEventListener('change', savePrefs);

// Restore saved preferences + ?room= invite code auto-fill on load
(() => {
  const p = loadPrefs();
  if (p.playerName) ($<HTMLInputElement>('player-name-input')).value = p.playerName;
  if (p.selectedTeam === 'blue' || p.selectedTeam === 'red') {
    selectedTeam = p.selectedTeam;
    document.querySelectorAll('#team-select .seg-btn').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.team === selectedTeam));
  }
  if (p.selectedChamp && ALL_CHAMPIONS.includes(p.selectedChamp)) {
    selectedChamp = p.selectedChamp;
    selectedSpellD = CHAMPION_SPECS[selectedChamp].defaultD;
    selectedSpellF = CHAMPION_SPECS[selectedChamp].defaultF;
    buildChampGrid();
    renderSpellPickers();
  }
  if (p.botDifficulty === 'easy' || p.botDifficulty === 'normal' || p.botDifficulty === 'hard') {
    selectedDifficulty = p.botDifficulty;
    document.querySelectorAll('#diff-select .seg-btn').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.diff === selectedDifficulty));
  }
  if (p.castMode === 'quick' || p.castMode === 'quick_indicator' || p.castMode === 'normal') {
    setCast(p.castMode);
  }
  if (typeof p.sfxVolume === 'number') {
    const v = Math.max(0, Math.min(100, p.sfxVolume));
    audio.volume = v / 100;
    ($<HTMLInputElement>('set-vol-range')).value = String(v);
    $('set-vol-pct').textContent = `${v}%`;
  }
  if (typeof p.muted === 'boolean') {
    audio.muted = p.muted;
    $('hud-mute-btn').textContent = p.muted ? 'Muted' : 'SFX';
  }
  if (typeof p.wasdPan === 'boolean') {
    input.wasdPan = p.wasdPan;
    ($<HTMLInputElement>('set-wasd-check')).checked = p.wasdPan;
  }

  const inviteRoom = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
  if (inviteRoom) {
    mode = 'mp';
    document.querySelectorAll('#mode-select .seg-btn').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.mode === 'mp'));
    $('solo-actions').classList.add('hidden');
    $('mp-actions').classList.remove('hidden');
    $('mp-name-wrap').classList.remove('hidden');
    ($<HTMLInputElement>('room-code-input')).value = inviteRoom.slice(0, 6);
  }
})();
$('start-mp-btn').addEventListener('click', () => { if (transport instanceof WebSocketRiftTransport) transport.startMatch(); });
$('leave-room-btn').addEventListener('click', () => { transport?.dispose(); transport = null; $('lobby-panel').classList.add('hidden'); $('setup-panel').classList.remove('hidden'); });
$('rematch-btn').addEventListener('click', () => transport?.rematch());
function returnToMenu(): void {
  transport?.dispose(); transport = null; latestSnap = null; inGame = false; input.setActive(false);
  reconnectDialog.close();
  toggleShop(false);
  toggleSettings(false);
  $('scoreboard-modal').classList.add('hidden');
  $('result-overlay').classList.add('hidden'); $('hud').classList.add('hidden');
  $('lobby-panel').classList.add('hidden'); $('setup-panel').classList.remove('hidden'); $('menu-overlay').classList.remove('hidden');
}
$('back-menu-btn').addEventListener('click', returnToMenu);
$('cancel-reconnect').addEventListener('click', returnToMenu);
reconnectDialog.addEventListener('cancel', returnToMenu);

window.addEventListener('resize', () => camera.resize(canvas));
camera.resize(canvas);

let lastMs = performance.now();
let fpsAcc = 0;
let fpsCount = 0;

function frame(now: number): void {
  const dtMs = now - lastMs;
  lastMs = now;
  fpsAcc += dtMs;
  fpsCount++;
  if (fpsAcc > 500) {
    const fps = Math.round((fpsCount * 1000) / Math.max(1, fpsAcc));
    $('hud-fps').textContent = `${fps} FPS`;
    const pingEl = $('hud-ping');
    if (transport instanceof WebSocketRiftTransport) {
      const ms = transport.getPingMs();
      pingEl.textContent = `${ms} ms`;
      pingEl.classList.toggle('med', ms >= 60 && ms < 120);
      pingEl.classList.toggle('bad', ms >= 120);
    } else {
      pingEl.textContent = 'LOCAL';
      pingEl.classList.remove('med', 'bad');
    }
    fpsAcc = 0;
    fpsCount = 0;
  }

  const meta = transport?.getMeta();
  const myTeam = meta?.team ?? selectedTeam;
  if (inGame && latestSnap) {
    const me = latestSnap.champions.find((c) => c.slot === meta?.slot);
    input.updateCamera(Math.min(0.1, dtMs / 1000), me ? { x: me.x, y: me.y } : undefined);
  }

  const wsT = transport instanceof WebSocketRiftTransport ? transport : null;
  const resolvePos = wsT
    ? (k: 'champion' | 'minion', id: number, x: number, y: number) => wsT.getInterpolatedPos(k, id, x, y)
    : (_k: 'champion' | 'minion', _id: number, x: number, y: number) => ({ x, y });

  renderer.render(ctx, camera, latestSnap, input, myTeam, resolvePos, meta?.slot);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
