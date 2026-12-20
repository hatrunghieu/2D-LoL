import type {
  C2SMessage,
  HeroId,
  PlayerCommand,
  ReplayData,
  RoomStateInfo,
  S2CMessage,
  SlotId,
  Team,
  TeamSnapshot
} from '@glasswake/shared';
import type { IGameTransport, OpponentStatus, TransportMeta } from './transport.js';

const STORAGE_KEY = 'glasswake_reconnect';

interface InterpPos {
  prevX: number;
  prevY: number;
  currX: number;
  currY: number;
}

/**
 * WebSocket transport connecting to authoritative Node server at `/ws`.
 * Persists reconnect token in sessionStorage, discards stale interpolation on
 * `resetInterpolation`, and requests a fresh snapshot on tab visibility return.
 */
export class WebSocketTransport implements IGameTransport {
  public onSnapshot: ((snap: TeamSnapshot) => void) | null = null;
  public onRoomState: ((room: RoomStateInfo) => void) | null = null;
  public onMatchStarted: ((meta: TransportMeta) => void) | null = null;
  public onOpponentStatus: ((status: OpponentStatus) => void) | null = null;
  public onError: ((msg: string) => void) | null = null;

  private ws: WebSocket | null = null;
  private disposed = false;
  private roomCode = '';
  private reconnectToken = '';
  private slot: SlotId = 0;
  private team: Team = 'west';
  private hero: HeroId = 'brin';
  private seed = 1042;
  private reconnectTimer: number | null = null;

  // Snapshot interpolation state
  private lastSnapTime = 0;
  private heroInterp = new Map<number, InterpPos>();
  private minionInterp = new Map<number, InterpPos>();
  private visibilityHandler: () => void;

  constructor() {
    this.visibilityHandler = () => {
      if (!document.hidden && this.ws?.readyState === WebSocket.OPEN && this.roomCode) {
        this.sendRaw({ type: 'request_snapshot' });
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private getWsUrl(): string {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
  }

  private connect(onOpen: () => void): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this.ws.readyState === WebSocket.OPEN) onOpen();
      return;
    }

    const ws = new WebSocket(this.getWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed) {
        ws.close();
        return;
      }
      onOpen();
    };

    ws.onmessage = (ev) => {
      let msg: S2CMessage;
      try {
        msg = JSON.parse(String(ev.data)) as S2CMessage;
      } catch {
        return;
      }
      this.handleMessage(msg);
    };

    ws.onclose = () => {
      if (this.disposed) return;
      if (this.roomCode && this.reconnectToken) {
        this.reconnectTimer = window.setTimeout(() => {
          this.connect(() => {
            this.sendRaw({
              type: 'reconnect',
              roomCode: this.roomCode,
              reconnectToken: this.reconnectToken
            });
          });
        }, 1200);
      }
    };

    ws.onerror = () => {
      if (!this.disposed) {
        this.onError?.('WebSocket connection error — is the server running?');
      }
    };
  }

  private sendRaw(msg: C2SMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private handleMessage(msg: S2CMessage): void {
    switch (msg.type) {
      case 'room_joined':
        this.roomCode = msg.roomCode;
        this.slot = msg.slot;
        this.team = msg.team;
        this.reconnectToken = msg.reconnectToken;
        this.seed = msg.room.seed;
        this.hero = msg.room.slots[msg.slot].hero;
        try {
          sessionStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ roomCode: this.roomCode, reconnectToken: this.reconnectToken })
          );
        } catch {
          // ignore storage errors
        }
        this.onRoomState?.(msg.room);
        break;

      case 'room_state':
        this.seed = msg.room.seed;
        this.hero = msg.room.slots[this.slot].hero;
        this.team = msg.room.slots[this.slot].team;
        this.onRoomState?.(msg.room);
        break;

      case 'match_started':
        this.slot = msg.slot;
        this.team = msg.team;
        this.seed = msg.room.seed;
        this.hero = msg.room.slots[msg.slot].hero;
        this.heroInterp.clear();
        this.minionInterp.clear();
        this.onMatchStarted?.(this.getMeta());
        break;

      case 'snapshot': {
        const snap = msg.snapshot;
        if (snap.resetInterpolation) {
          this.heroInterp.clear();
          this.minionInterp.clear();
        }
        this.recordInterp(snap);
        this.lastSnapTime = performance.now();
        this.onSnapshot?.(snap);
        break;
      }

      case 'opponent_status':
        this.onOpponentStatus?.(msg);
        break;

      case 'error':
        this.onError?.(msg.message);
        break;
    }
  }

  private recordInterp(snap: TeamSnapshot): void {
    const aliveHeroIds = new Set<number>();
    for (const h of snap.heroes) {
      aliveHeroIds.add(h.id);
      const ex = this.heroInterp.get(h.id);
      if (ex) {
        ex.prevX = ex.currX;
        ex.prevY = ex.currY;
        ex.currX = h.x;
        ex.currY = h.y;
      } else {
        this.heroInterp.set(h.id, { prevX: h.x, prevY: h.y, currX: h.x, currY: h.y });
      }
    }
    for (const k of this.heroInterp.keys()) if (!aliveHeroIds.has(k)) this.heroInterp.delete(k);

    const aliveMinionIds = new Set<number>();
    for (const m of snap.minions) {
      aliveMinionIds.add(m.id);
      const ex = this.minionInterp.get(m.id);
      if (ex) {
        ex.prevX = ex.currX;
        ex.prevY = ex.currY;
        ex.currX = m.x;
        ex.currY = m.y;
      } else {
        this.minionInterp.set(m.id, { prevX: m.x, prevY: m.y, currX: m.x, currY: m.y });
      }
    }
    for (const k of this.minionInterp.keys()) if (!aliveMinionIds.has(k)) this.minionInterp.delete(k);
  }

  /** Blend factor [0..1] between previous and latest 15 Hz server snapshot. */
  public getInterpolatedPos(kind: 'hero' | 'minion', id: number, fallbackX: number, fallbackY: number): { x: number; y: number } {
    const map = kind === 'hero' ? this.heroInterp : this.minionInterp;
    const entry = map.get(id);
    if (!entry) return { x: fallbackX, y: fallbackY };
    const t = Math.min(1, Math.max(0, (performance.now() - this.lastSnapTime) / 66.67));
    return {
      x: entry.prevX + (entry.currX - entry.prevX) * t,
      y: entry.prevY + (entry.currY - entry.prevY) * t
    };
  }

  public createRoom(hero: HeroId, team: Team, playerName: string, seed: number): void {
    this.connect(() => {
      this.sendRaw({ type: 'create_room', hero, team, playerName, seed });
    });
  }

  public joinRoom(roomCode: string, playerName: string): void {
    const clean = roomCode.trim().toUpperCase();
    this.connect(() => {
      this.sendRaw({ type: 'join_room', roomCode: clean, playerName });
    });
  }

  public startMatch(): void {
    this.sendRaw({ type: 'start_match' });
  }

  public getMeta(): TransportMeta {
    return {
      mode: 'mp',
      slot: this.slot,
      team: this.team,
      hero: this.hero,
      seed: this.seed,
      paused: false
    };
  }

  public sendCommand(cmd: Omit<PlayerCommand, 'slot'>): void {
    this.sendRaw({ type: 'command', cmd });
  }

  public rematch(): void {
    this.sendRaw({ type: 'rematch', swapHeroes: false });
  }

  public swapHeroes(): void {
    this.sendRaw({ type: 'rematch', swapHeroes: true });
  }

  public exportReplay(): ReplayData | null {
    return null;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.roomCode = '';
    this.reconnectToken = '';
  }
}
