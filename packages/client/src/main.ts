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
  RECOMMENDED_ITEMS,
  SUMMONER_SPELLS,
  TICK_RATE,
  type AbilityKey,
  type BotDifficulty,
  type ChampionId,
  type RiftSnapshot,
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
let shopCat = 'rec';
let transport: IGameTransport | null = null;
let latestSnap: RiftSnapshot | null = null;
let inGame = false;
let resultShown = false;
let announcerUntil = 0;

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

function buildChampGrid(): void {
  const grid = $('champ-select');
  grid.innerHTML = '';
  // 2 rows × 5 columns grouped by role: Top, Jungle, Mid, ADC, Support
  const ordered: ChampionId[] = [
    CHAMPIONS_BY_ROLE.top[0], CHAMPIONS_BY_ROLE.jungle[0], CHAMPIONS_BY_ROLE.mid[0], CHAMPIONS_BY_ROLE.adc[0], CHAMPIONS_BY_ROLE.support[0],
    CHAMPIONS_BY_ROLE.top[1], CHAMPIONS_BY_ROLE.jungle[1], CHAMPIONS_BY_ROLE.mid[1], CHAMPIONS_BY_ROLE.adc[1], CHAMPIONS_BY_ROLE.support[1]
  ];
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
      grid.querySelectorAll('.champ-card').forEach((el) => el.classList.remove('active'));
      btn.classList.add('active');
    });
    grid.appendChild(btn);
  }
}
buildChampGrid();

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

function toggleShop(force?: boolean): void {
  shopOpen = force !== undefined ? force : !shopOpen;
  $('shop-modal').classList.toggle('hidden', !shopOpen);
  if (shopOpen) renderShop();
}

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

$<HTMLInputElement>('chat-input').addEventListener('keydown', (e) => {
  const ci = e.currentTarget as HTMLInputElement;
  e.stopPropagation();
  if (e.key === 'Escape') {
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
  $('shop-gold').textContent = `${Math.floor(me.gold)}g`;
  const f = getTeamFountain(myTeam);
  const inFountain = !me.alive || Math.hypot(me.x - f.x, me.y - f.y) <= FOUNTAIN_SHOP_RADIUS;
  $('shop-note').textContent = inFountain ? 'Click item to buy · Auto-combines components · Right-click inv to sell' : 'Return to Fountain (B) to buy/sell';
  const undoBtn = $<HTMLButtonElement>('shop-undo-btn');
  undoBtn.disabled = !me.canUndoShop || !inFountain;

  const list =
    shopCat === 'rec'
      ? RECOMMENDED_ITEMS[me.champion].map((id) => ITEM_BY_ID[id]!).filter(Boolean)
      : shopCat === 'all'
        ? ITEMS
        : ITEMS.filter((i) => i.category === shopCat);

  grid.innerHTML = '';
  for (const item of list) {
    const plan = computePurchasePlan(me.items, item.id);
    const owned = !item.consumableHeal && me.items.includes(item.id) && !plan.ok && plan.reason === 'Already owned';
    const cantAfford = me.gold < plan.cost;
    const blocked = !plan.ok || cantAfford || !inFountain;
    const btn = document.createElement('button');
    btn.className = `item-card${blocked ? ' unaffordable' : ''}`;
    btn.title = !inFountain
      ? 'Return to Fountain (B) to buy'
      : !plan.ok
        ? plan.reason ?? 'Unavailable'
        : cantAfford
          ? `Need ${Math.ceil(plan.cost - me.gold)} more gold`
          : item.passiveDesc ?? `Buy ${item.name}`;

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
          .map((cid) => `<img class="item-recipe-mini ${me.items.includes(cid) ? 'owned' : 'missing'}" src="${itemIconUrl(cid)}" title="${ITEM_BY_ID[cid]?.name ?? cid}" alt="" />`)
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
    btn.addEventListener('click', () => {
      input.emit('buy_item', { itemId: item.id });
    });
    grid.appendChild(btn);
  }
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
    $('menu-overlay').classList.add('hidden');
    $('result-overlay').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('shop-modal').classList.add('hidden');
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
    slotEl.classList.toggle('unranked', me.ranks[key] <= 0);
    slotEl.classList.toggle(
      'active-recast',
      (key === 'q' && me.leeQMarkActive) || (key === 'r' && me.ahriRCharges > 0) || (key === 'e' && me.luxEActive)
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
    pips.innerHTML = Array.from({ length: maxR }, (_, i) => `<div class="pip${i < me.ranks[key] ? ' on' : ''}"></div>`).join('');
    const lvlBtn = document.querySelector(`.lvlup-btn[data-lvl="${key}"]`) as HTMLButtonElement;
    const canLvl =
      me.skillPoints > 0 &&
      (key === 'r' ? me.ranks.r < (me.level >= 16 ? 3 : me.level >= 11 ? 2 : me.level >= 6 ? 1 : 0) : me.ranks[key] < Math.min(5, Math.ceil(me.level / 2)));
    lvlBtn.classList.toggle('hidden', !canLvl);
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
  inv.innerHTML = '';
  me.items.forEach((id, idx) => {
    const cell = document.createElement('div');
    cell.className = `inv-slot${id ? ' filled' : ''}`;
    const keyTag = `<span class="inv-key">${idx + 1}</span>`;
    if (id) {
      const spec = ITEM_BY_ID[id];
      const itemName = spec?.name ?? id;
      const cdHtml =
        id === 'zhonyas' && me.zhonyaCd > 0
          ? `<div class="cd-mask">${Math.ceil(me.zhonyaCd / TICK_RATE)}</div>`
          : id === 'locket' && me.locketCd > 0
            ? `<div class="cd-mask">${Math.ceil(me.locketCd / TICK_RATE)}</div>`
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
    inv.appendChild(cell);
  });

  $('hud-gold').textContent = `${Math.floor(me.gold)}g`;
  $('hud-stats').textContent = `AD ${me.stats.ad} · AP ${me.stats.ap} · ARM ${me.stats.armor} · MR ${me.stats.mr}`;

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
document.querySelectorAll('#diff-select .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#diff-select .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedDifficulty = (btn as HTMLElement).dataset.diff as BotDifficulty;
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
  });
});

const setCast = (cm: CastMode) => {
  input.castMode = cm;
  input.indicatorAbility = null;
  document.querySelectorAll('#cast-select .seg-btn').forEach((b) => b.classList.toggle('active', (b as HTMLElement).dataset.cast === cm || (cm === 'quick_indicator' && (b as HTMLElement).dataset.cast === 'indicator')));
  $('hud-cast-btn').textContent = cm === 'quick' ? 'Quick' : cm === 'quick_indicator' ? 'Q+Ind' : 'Norm';
  $<HTMLSelectElement>('set-cast-select').value = cm;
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
$('hud-settings-btn').addEventListener('click', () => $('settings-modal').classList.toggle('hidden'));
$('close-settings-btn').addEventListener('click', () => $('settings-modal').classList.add('hidden'));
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
  $('settings-modal').classList.add('hidden');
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
$('hud-mute-btn').addEventListener('click', () => { audio.muted = !audio.muted; $('hud-mute-btn').textContent = audio.muted ? 'Muted' : 'SFX'; });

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

$('copy-code-btn').addEventListener('click', () => { void navigator.clipboard?.writeText($('lobby-code').textContent ?? ''); });
$('start-mp-btn').addEventListener('click', () => { if (transport instanceof WebSocketRiftTransport) transport.startMatch(); });
$('leave-room-btn').addEventListener('click', () => { transport?.dispose(); transport = null; $('lobby-panel').classList.add('hidden'); $('setup-panel').classList.remove('hidden'); });
$('rematch-btn').addEventListener('click', () => transport?.rematch());
function returnToMenu(): void {
  transport?.dispose(); transport = null; latestSnap = null; inGame = false; input.setActive(false);
  reconnectDialog.close();
  toggleShop(false);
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
