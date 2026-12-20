import type {
  BotDifficulty,
  C2SMessage,
  ChampionId,
  PlayerCommand,
  RiftSnapshot,
  RoomStateInfo,
  S2CMessage,
  SlotId,
  SummonerSpellId,
  Team
} from '@glasswake/shared';
import type { ChatMsg, IGameTransport, PlayerStatusMsg, TransportMeta } from './transport.js';

interface Interp {
  px: number;
  py: number;
  cx: number;
  cy: number;
}

export class WebSocketRiftTransport implements IGameTransport {
  public onSnapshot: ((snap: RiftSnapshot) => void) | null = null;
  public onRoomState: ((room: RoomStateInfo) => void) | null = null;
  public onMatchStarted: ((meta: TransportMeta) => void) | null = null;
  public onPlayerStatus: ((st: PlayerStatusMsg) => void) | null = null;
  public onError: ((msg: string) => void) | null = null;
  public onReconnecting: ((active: boolean) => void) | null = null;
  public onChat: ((msg: ChatMsg) => void) | null = null;
  public pingMs = 0;

  private ws: WebSocket | null = null;
  private disposed = false;
  private roomCode = '';
  private token = '';
  private slot: SlotId = 0;
  private team: Team = 'blue';
  private champion: ChampionId = 'ahri';
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnecting = false;
  private lastSnapAt = 0;
  private lastFullSnap: RiftSnapshot | null = null;
  private champPos = new Map<number, Interp>();
  private minionPos = new Map<number, Interp>();
  private visHandler: () => void;

  constructor() {
    this.visHandler = () => {
      if (!document.hidden && this.ws?.readyState === WebSocket.OPEN && this.roomCode) {
        this.sendRaw({ type: 'request_snapshot' });
      }
    };
    document.addEventListener('visibilitychange', this.visHandler);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const sendPing = () => {
      if (this.ws?.readyState === WebSocket.OPEN && !this.reconnecting) {
        this.sendRaw({ type: 'net_ping', clientTime: performance.now() });
      }
    };
    sendPing();
    this.pingTimer = window.setInterval(sendPing, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private connect(onOpen: () => void): void {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      if (this.disposed) return ws.close();
      this.startPingLoop();
      onOpen();
    };
    ws.onmessage = (ev) => {
      if (this.disposed) return;
      let msg: S2CMessage;
      try {
        msg = JSON.parse(String(ev.data)) as S2CMessage;
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onclose = () => {
      this.stopPingLoop();
      if (this.disposed || !this.roomCode || !this.token) return;
      if (!this.reconnecting) {
        this.reconnecting = true;
        this.onReconnecting?.(true);
      }
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        this.connect(() => this.sendRaw({ type: 'reconnect', roomCode: this.roomCode, reconnectToken: this.token }));
      }, 1200);
    };
    ws.onerror = () => {
      if (!this.disposed && !this.roomCode) this.onError?.('WebSocket error — make sure the server is running.');
    };
  }

  private sendRaw(msg: C2SMessage): void {
    if (this.reconnecting && msg.type !== 'reconnect') return;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private handle(msg: S2CMessage): void {
    if (msg.type === 'net_pong') {
      this.pingMs = Math.max(0, Math.round(performance.now() - msg.clientTime));
      return;
    }
    if (msg.type === 'chat') {
      this.onChat?.(msg);
      return;
    }

    // The socket can open well before the restored room or match is ready.
    if (this.reconnecting && (msg.type === 'room_joined' || msg.type === 'snapshot')) {
      this.reconnecting = false;
      this.onReconnecting?.(false);
    }
    if (msg.type === 'room_joined') {
      this.roomCode = msg.roomCode;
      this.slot = msg.slot;
      this.team = msg.team;
      this.token = msg.reconnectToken;
      this.champion = msg.room.slots[msg.slot]?.champion ?? this.champion;
      this.onRoomState?.(msg.room);
    } else if (msg.type === 'room_state') {
      this.onRoomState?.(msg.room);
    } else if (msg.type === 'match_started') {
      this.slot = msg.slot;
      this.team = msg.team;
      this.champion = msg.room.slots[msg.slot]?.champion ?? this.champion;
      this.champPos.clear();
      this.minionPos.clear();
      this.lastFullSnap = null;
      this.onMatchStarted?.(this.getMeta());
    } else if (msg.type === 'snapshot') {
      if (msg.snapshot.resetInterpolation) {
        this.champPos.clear();
        this.minionPos.clear();
      }
      this.lastFullSnap = msg.snapshot;
      this.recordInterp(msg.snapshot);
      this.lastSnapAt = performance.now();
      this.onSnapshot?.(msg.snapshot);
    } else if (msg.type === 'snapshot_delta') {
      if (!this.lastFullSnap) {
        this.sendRaw({ type: 'request_snapshot' });
        return;
      }
      const merged: RiftSnapshot = {
        ...this.lastFullSnap,
        ...msg.delta,
        structures: msg.delta.structures ?? this.lastFullSnap.structures,
        monsters: msg.delta.monsters ?? this.lastFullSnap.monsters,
        wards: msg.delta.wards ?? this.lastFullSnap.wards,
        pings: msg.delta.pings ?? this.lastFullSnap.pings,
        souls: msg.delta.souls ?? this.lastFullSnap.souls
      };
      this.lastFullSnap = merged;
      this.recordInterp(merged);
      this.lastSnapAt = performance.now();
      this.onSnapshot?.(merged);
    } else if (msg.type === 'player_status') {
      this.onPlayerStatus?.(msg);
    } else if (msg.type === 'error') {
      this.onError?.(msg.message);
    }
  }

  private recordInterp(snap: RiftSnapshot): void {
    for (const c of snap.champions) {
      const e = this.champPos.get(c.id);
      if (e) { e.px = e.cx; e.py = e.cy; e.cx = c.x; e.cy = c.y; }
      else this.champPos.set(c.id, { px: c.x, py: c.y, cx: c.x, cy: c.y });
    }
    for (const m of snap.minions) {
      const e = this.minionPos.get(m.id);
      if (e) { e.px = e.cx; e.py = e.cy; e.cx = m.x; e.cy = m.y; }
      else this.minionPos.set(m.id, { px: m.x, py: m.y, cx: m.x, cy: m.y });
    }
  }

  public getInterpolatedPos(kind: 'champion' | 'minion', id: number, fx: number, fy: number): { x: number; y: number } {
    const e = (kind === 'champion' ? this.champPos : this.minionPos).get(id);
    if (!e) return { x: fx, y: fy };
    const t = Math.min(1, Math.max(0, (performance.now() - this.lastSnapAt) / 66.67));
    return { x: e.px + (e.cx - e.px) * t, y: e.py + (e.cy - e.py) * t };
  }

  public createRoom(
    team: Team,
    champion: ChampionId,
    playerName: string,
    spellD?: SummonerSpellId,
    spellF?: SummonerSpellId,
    botDifficulty?: BotDifficulty
  ): void {
    this.connect(() =>
      this.sendRaw({ type: 'create_room', team, champion, playerName, spellD, spellF, botDifficulty })
    );
  }

  public joinRoom(
    roomCode: string,
    team: Team,
    champion: ChampionId,
    playerName: string,
    spellD?: SummonerSpellId,
    spellF?: SummonerSpellId
  ): void {
    this.connect(() =>
      this.sendRaw({
        type: 'join_room',
        roomCode: roomCode.trim().toUpperCase(),
        team,
        champion,
        playerName,
        spellD,
        spellF
      })
    );
  }

  public updateSlot(patch: {
    team?: Team;
    champion?: ChampionId;
    spellD?: SummonerSpellId;
    spellF?: SummonerSpellId;
  }): void {
    this.sendRaw({ type: 'update_slot', ...patch });
  }

  public setReady(ready: boolean): void {
    this.sendRaw({ type: 'set_ready', ready });
  }

  public setDifficulty(botDifficulty: BotDifficulty): void {
    this.sendRaw({ type: 'set_difficulty', botDifficulty });
  }

  public sendChat(text: string, all = false): void {
    this.sendRaw({ type: 'chat', text, all });
  }

  public startMatch(): void {
    this.sendRaw({ type: 'start_match' });
  }

  public getMeta(): TransportMeta {
    return { mode: 'mp', slot: this.slot, team: this.team, champion: this.champion, paused: false };
  }

  public getPingMs(): number {
    return this.pingMs;
  }

  public sendCommand(cmd: Omit<PlayerCommand, 'slot'>): void {
    this.sendRaw({ type: 'command', cmd });
  }

  public rematch(): void {
    this.sendRaw({ type: 'rematch' });
  }

  public dispose(): void {
    this.disposed = true;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    document.removeEventListener('visibilitychange', this.visHandler);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
    }
  }
}
