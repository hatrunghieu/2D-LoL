import {
  HERO_SPECS,
  SCRAP_DAMAGE_PER_UPGRADE,
  SCRAP_MAX_UPGRADES,
  SCRAP_PER_UPGRADE,
  TEAM_SPAWN,
  TICK_RATE,
  type HeroId,
  type RoomStateInfo,
  type Team,
  type TeamSnapshot
} from '@glasswake/shared';
import { AudioEngine } from './audio.js';
import { Camera } from './camera.js';
import { InputController } from './input.js';
import { ArenaRenderer } from './renderer.js';
import { TerrainTileCache } from './tileCache.js';
import { LocalSimTransport, type IGameTransport } from './transport.js';
import { WebSocketTransport } from './wsTransport.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('arena-canvas');
const ctx = canvas.getContext('2d')!;

const camera = new Camera();
const tileCache = new TerrainTileCache();
const renderer = new ArenaRenderer(tileCache);
const audio = new AudioEngine();

let mode: 'solo' | 'mp' = 'solo';
let selectedHero: HeroId = 'brin';
let selectedSide: Team = 'west';
let transport: IGameTransport | null = null;
let latestSnap: TeamSnapshot | null = null;
let inGame = false;
let resultShown = false;

// Frame time tracking for p95 display
const frameTimes: number[] = [];
let lastRafMs = performance.now();
let lastPerfUpdate = 0;

const input = new InputController(
  canvas,
  camera,
  () => latestSnap,
  () => transport?.getMeta().team ?? selectedSide,
  (cmd) => transport?.sendCommand(cmd)
);

function formatClock(ticks: number): string {
  const sec = Math.floor(ticks / TICK_RATE);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function wireTransport(t: IGameTransport): void {
  transport?.dispose();
  transport = t;
  latestSnap = null;
  resultShown = false;

  t.onMatchStarted = (meta) => {
    inGame = true;
    resultShown = false;
    $('menu-overlay').classList.add('hidden');
    $('result-overlay').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('opponent-banner').classList.add('hidden');
    input.setActive(true);
    const sp = TEAM_SPAWN[meta.team];
    camera.centerOn(sp.x + (meta.team === 'west' ? 280 : -280), sp.y);
  };

  t.onSnapshot = (snap) => {
    latestSnap = snap;
    const myTeam = t.getMeta().team;

    for (const ev of snap.events) {
      if (ev.type === 'damage') {
        if (ev.amount > 0) {
          renderer.pushFloatingText(ev.x, ev.y - 26, `-${ev.amount}`, ev.isTower ? '#ffbe66' : '#f7f9fa');
        }
        if (ev.absorbed > 0) {
          renderer.pushFloatingText(ev.x, ev.y - 44, `(${ev.absorbed})`, '#bfe8ff');
        }
      } else if (ev.type === 'basic_hit' && ev.team === myTeam) {
        audio.playHit(ev.ranged);
      } else if (ev.type === 'ability_cast' && ev.team === myTeam) {
        audio.playCast(ev.ability);
      } else if (ev.type === 'reef_refund') {
        renderer.pushFloatingText(ev.x, ev.y - 20, 'REEF -3s!', '#80e5fa');
        if (ev.team === myTeam) audio.playRefund();
      } else if (ev.type === 'tide_refund') {
        renderer.pushFloatingText(ev.x, ev.y - 20, 'TIDE -3s!', '#80f7ff');
        if (ev.team === myTeam) audio.playRefund();
      } else if (ev.type === 'scrap_upgrade' && ev.team === myTeam) {
        audio.playScrap();
      } else if (ev.type === 'tower_aggro') {
        const me = snap.heroes.find((h) => h.team === myTeam);
        if (me && ev.targetHeroId === me.id) audio.playTowerAggro();
      }
    }

    updateHud(snap, myTeam);
    if (snap.matchResult !== 'ongoing' && !resultShown) {
      showResult(snap, myTeam);
    }
  };

  t.onRoomState = (room) => {
    renderLobby(room);
  };

  t.onOpponentStatus = (status) => {
    const el = $('opponent-banner');
    if (status.connected) {
      el.classList.add('hidden');
    } else if (status.botTakeover) {
      el.textContent = 'Opponent disconnected — Bot took over';
      el.classList.remove('hidden');
    } else {
      el.textContent = `Opponent disconnected — holding slot (${status.graceSecondsLeft}s)`;
      el.classList.remove('hidden');
    }
  };

  t.onError = (msg) => {
    const el = $('lobby-panel').classList.contains('hidden') ? $('menu-error') : $('lobby-error');
    el.textContent = msg;
    el.classList.remove('hidden');
  };
}

function updateHud(snap: TeamSnapshot, myTeam: Team): void {
  const west = snap.heroes.find((h) => h.team === 'west');
  const east = snap.heroes.find((h) => h.team === 'east');
  const me = snap.heroes.find((h) => h.team === myTeam);

  $('hud-west-kills').textContent = String(west?.kills ?? 0);
  $('hud-east-kills').textContent = String(east?.kills ?? 0);
  $('hud-clock').textContent = formatClock(snap.tick);
  $('hud-tide-pill').textContent = `Tide: ${snap.activeTide.toUpperCase()} (${Math.ceil(snap.tideSwitchInTicks / TICK_RATE)}s)`;

  const pauseEl = $('pause-banner');
  pauseEl.classList.toggle('hidden', !transport?.getMeta().paused);

  if (!me) return;
  const spec = HERO_SPECS[me.hero];
  $('hud-lh').textContent = `LH: ${me.lastHits}`;
  $('hud-hero-name').textContent = spec.name;
  $('hud-hero-team').textContent = me.team.toUpperCase();
  $('ab-q-name').textContent = me.hero === 'brin' ? 'Rivet' : 'Sound';
  $('ab-w-name').textContent = me.hero === 'brin' ? 'Dock' : 'Tack';

  const total = Math.max(me.maxHp, me.hp + me.shield);
  $('hud-hp-fill').style.width = `${(me.hp / total) * 100}%`;
  $('hud-shield-fill').style.left = `${(me.hp / total) * 100}%`;
  $('hud-shield-fill').style.width = `${(me.shield / total) * 100}%`;
  $('hud-hp-text').textContent = me.shield > 0 ? `${me.hp} (+${me.shield}) / ${me.maxHp}` : `${me.hp} / ${me.maxHp}`;

  const scrapInTier = me.upgrades >= SCRAP_MAX_UPGRADES ? SCRAP_PER_UPGRADE : me.scrap % SCRAP_PER_UPGRADE;
  $('hud-scrap-fill').style.width = `${(scrapInTier / SCRAP_PER_UPGRADE) * 100}%`;
  $('hud-scrap-text').textContent = `Scrap ${me.scrap} (${me.upgrades}/${SCRAP_MAX_UPGRADES}) · +${me.upgrades * SCRAP_DAMAGE_PER_UPGRADE} DMG`;

  const cdQ = $('cd-q');
  const cdW = $('cd-w');
  if (me.qCooldown > 0) {
    cdQ.textContent = (me.qCooldown / TICK_RATE).toFixed(1);
    cdQ.classList.remove('hidden');
  } else {
    cdQ.classList.add('hidden');
  }
  if (me.wCooldown > 0) {
    cdW.textContent = (me.wCooldown / TICK_RATE).toFixed(1);
    cdW.classList.remove('hidden');
  } else {
    cdW.classList.add('hidden');
  }

  $('hud-stat-atk').textContent = String(spec.basic.damage + me.upgrades * SCRAP_DAMAGE_PER_UPGRADE);
  $('hud-stat-arm').textContent = String(me.armor);
  $('hud-stat-spd').textContent = String(Math.round(spec.speedPerSec * (me.inActiveTide ? 1.35 : 1)));
  $('hud-stat-kd').textContent = `${me.kills}/${me.deaths}`;

  const resp = $('respawn-banner');
  if (!me.alive) {
    const left = Math.max(0, Math.ceil((me.respawnTick - snap.tick) / TICK_RATE));
    $('respawn-sec').textContent = String(left);
    resp.classList.remove('hidden');
  } else {
    resp.classList.add('hidden');
  }
}

function showResult(snap: TeamSnapshot, myTeam: Team): void {
  resultShown = true;
  inGame = false;
  input.setActive(false);

  const won =
    (snap.matchResult === 'west_win' && myTeam === 'west') ||
    (snap.matchResult === 'east_win' && myTeam === 'east');
  const isDraw = snap.matchResult === 'draw';

  const title = $('result-title');
  title.classList.remove('defeat', 'draw');
  if (isDraw) {
    title.textContent = 'DRAW';
    title.classList.add('draw');
    $('result-sub').textContent = 'Both engines fell simultaneously';
  } else if (won) {
    title.textContent = 'VICTORY';
    $('result-sub').textContent = 'Opposing engine destroyed';
  } else {
    title.textContent = 'DEFEAT';
    title.classList.add('defeat');
    $('result-sub').textContent = 'Your engine has fallen';
  }

  audio.playMatchEnd(won);

  const me = snap.heroes.find((h) => h.team === myTeam);
  $('res-time').textContent = formatClock(snap.tick);
  $('res-kd').textContent = `${me?.kills ?? 0} / ${me?.deaths ?? 0}`;
  $('res-lh').textContent = String(me?.lastHits ?? 0);
  $('res-scrap').textContent = `${me?.scrap ?? 0} / ${me?.upgrades ?? 0}`;

  $('download-replay-btn').classList.toggle('hidden', transport?.getMeta().mode !== 'solo');
  $('result-overlay').classList.remove('hidden');
}

function renderLobby(room: RoomStateInfo): void {
  $('setup-panel').classList.add('hidden');
  $('lobby-panel').classList.remove('hidden');
  $('lobby-code').textContent = room.roomCode;
  $('lobby-error').classList.add('hidden');

  const wrap = $('lobby-slots');
  wrap.innerHTML = '';
  for (const s of room.slots) {
    const div = document.createElement('div');
    div.className = 'lobby-slot-card';
    div.innerHTML = `
      <div><strong>${s.team.toUpperCase()}</strong> · ${s.hero.toUpperCase()}</div>
      <div style="color:#8eaab8;font-size:11px;margin-top:4px;">
        ${s.isBot ? 'Bot Opponent' : `${s.playerName} (${s.connected ? 'Ready' : 'Offline'})`}
      </div>
    `;
    wrap.appendChild(div);
  }
}

// Menu controls
document.querySelectorAll('#mode-select .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#mode-select .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    mode = (btn as HTMLElement).dataset.mode as 'solo' | 'mp';
    $('solo-actions').classList.toggle('hidden', mode !== 'solo');
    $('mp-actions').classList.toggle('hidden', mode !== 'mp');
    $('mp-name-wrap').classList.toggle('hidden', mode !== 'mp');
  });
});

document.querySelectorAll('#hero-select .hero-card').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#hero-select .hero-card').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedHero = (btn as HTMLElement).dataset.hero as HeroId;
  });
});

document.querySelectorAll('#side-select .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#side-select .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedSide = (btn as HTMLElement).dataset.side as Team;
  });
});

function setCastMode(cm: 'quick' | 'indicator'): void {
  input.castMode = cm;
  input.activeIndicator = null;
  document.querySelectorAll('#cast-select .seg-btn').forEach((b) => {
    b.classList.toggle('active', (b as HTMLElement).dataset.cast === cm);
  });
  $('hud-cast-toggle').textContent = cm === 'quick' ? 'Quick' : 'Indic';
}

document.querySelectorAll('#cast-select .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    setCastMode((btn as HTMLElement).dataset.cast as 'quick' | 'indicator');
  });
});

$('hud-cast-toggle').addEventListener('click', () => {
  setCastMode(input.castMode === 'quick' ? 'indicator' : 'quick');
});

$('hud-mute-btn').addEventListener('click', () => {
  audio.muted = !audio.muted;
  $('hud-mute-btn').textContent = audio.muted ? 'SFX Off' : 'SFX On';
});

$('play-solo-btn').addEventListener('click', () => {
  const seed = Number(($<HTMLInputElement>('seed-input')).value) || 1042;
  const local = new LocalSimTransport(selectedHero, selectedSide, seed);
  wireTransport(local);
  local.start();
});

$('create-room-btn').addEventListener('click', () => {
  $('menu-error').classList.add('hidden');
  const seed = Number(($<HTMLInputElement>('seed-input')).value) || 1042;
  const name = ($<HTMLInputElement>('player-name-input')).value.trim() || 'Captain';
  const ws = new WebSocketTransport();
  wireTransport(ws);
  ws.createRoom(selectedHero, selectedSide, name, seed);
});

$('join-room-btn').addEventListener('click', () => {
  $('menu-error').classList.add('hidden');
  const code = ($<HTMLInputElement>('room-code-input')).value.trim();
  const name = ($<HTMLInputElement>('player-name-input')).value.trim() || 'Challenger';
  if (!code) {
    $('menu-error').textContent = 'Enter a 6-character room code';
    $('menu-error').classList.remove('hidden');
    return;
  }
  const ws = new WebSocketTransport();
  wireTransport(ws);
  ws.joinRoom(code, name);
});

$('copy-code-btn').addEventListener('click', () => {
  const code = $('lobby-code').textContent ?? '';
  void navigator.clipboard?.writeText(code);
  $('copy-code-btn').textContent = 'Copied!';
  setTimeout(() => ($('copy-code-btn').textContent = 'Copy Code'), 1200);
});

$('start-mp-btn').addEventListener('click', () => {
  if (transport instanceof WebSocketTransport) transport.startMatch();
});

$('leave-room-btn').addEventListener('click', () => {
  transport?.dispose();
  transport = null;
  $('lobby-panel').classList.add('hidden');
  $('setup-panel').classList.remove('hidden');
});

$('rematch-btn').addEventListener('click', () => {
  transport?.rematch();
});

$('swap-btn').addEventListener('click', () => {
  transport?.swapHeroes();
});

$('download-replay-btn').addEventListener('click', () => {
  const replay = transport?.exportReplay();
  if (!replay) return;
  const blob = new Blob([JSON.stringify(replay, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `glasswake-replay-seed${replay.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('back-menu-btn').addEventListener('click', () => {
  transport?.dispose();
  transport = null;
  latestSnap = null;
  inGame = false;
  input.setActive(false);
  $('result-overlay').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('lobby-panel').classList.add('hidden');
  $('setup-panel').classList.remove('hidden');
  $('menu-overlay').classList.remove('hidden');
});

// Resize handling
window.addEventListener('resize', () => camera.resize(canvas));
camera.resize(canvas);

// Render loop (independent of 30 Hz sim tick)
function frame(now: number): void {
  const dtMs = now - lastRafMs;
  lastRafMs = now;
  const dtSec = Math.min(0.1, Math.max(0, dtMs / 1000));

  frameTimes.push(dtMs);
  if (frameTimes.length > 180) frameTimes.shift();

  if (now - lastPerfUpdate > 400 && inGame) {
    lastPerfUpdate = now;
    const sorted = [...frameTimes].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 16.7;
    const fps = dtMs > 0 ? Math.round(1000 / Math.max(1, sorted[Math.floor(sorted.length / 2)] ?? 16.7)) : 60;
    const mib = (tileCache.approxBytes / (1024 * 1024)).toFixed(1);
    $('hud-perf').textContent = `${fps} FPS · p95 ${p95.toFixed(1)}ms · ${mib}M`;
  }

  const myTeam = transport?.getMeta().team ?? selectedSide;
  if (inGame && latestSnap) {
    const me = latestSnap.heroes.find((h) => h.team === myTeam);
    input.updateEdgePan(dtSec, me);
  }

  const wsTransport = transport instanceof WebSocketTransport ? transport : null;
  const resolver = wsTransport
    ? (k: 'hero' | 'minion', id: number, x: number, y: number) => wsTransport.getInterpolatedPos(k, id, x, y)
    : (_k: 'hero' | 'minion', _id: number, x: number, y: number) => ({ x, y });

  renderer.render(ctx, camera, latestSnap, input, myTeam, resolver);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
