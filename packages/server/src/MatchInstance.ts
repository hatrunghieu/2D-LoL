import {
  RECONNECT_GRACE_TICKS,
  Simulation,
  TICK_MS,
  TICK_RATE,
  type PlayerCommand,
  type S2CMessage,
  type SlotConfig,
  type SlotId,
  type Team
} from '@glasswake/shared';
import type { WebSocket } from 'ws';

interface SlotBinding {
  slot: SlotId;
  team: Team;
  reconnectToken: string;
  socket: WebSocket | null;
  connected: boolean;
  disconnectedAtTick: number | null;
  botTakeover: boolean;
  lastBroadcastGraceSec: number;
}

/**
 * Authoritative 30 Hz duel match instance.
 * Broadcasts full team views at 15 Hz (every 2 ticks) strictly filtering
 * concealed entities, targets, projectiles, and events before JSON serialization.
 */
export class MatchInstance {
  public readonly sim: Simulation;
  public readonly bindings: [SlotBinding, SlotBinding];
  private timer: NodeJS.Timeout | null = null;
  private onMatchEnd: () => void;
  private tickMs: number;
  private endedNotified = false;
  private clientSeq = 0;

  constructor(
    seed: number,
    slots: [SlotConfig, SlotConfig],
    tokens: [string, string],
    sockets: [WebSocket | null, WebSocket | null],
    onMatchEnd: () => void,
    tickMs: number = TICK_MS
  ) {
    this.sim = new Simulation({ seed, slots });
    this.onMatchEnd = onMatchEnd;
    this.tickMs = tickMs;
    this.bindings = [
      {
        slot: 0,
        team: slots[0].team,
        reconnectToken: tokens[0],
        socket: sockets[0],
        connected: sockets[0] !== null,
        disconnectedAtTick: null,
        botTakeover: slots[0].isBot,
        lastBroadcastGraceSec: -1
      },
      {
        slot: 1,
        team: slots[1].team,
        reconnectToken: tokens[1],
        socket: sockets[1],
        connected: sockets[1] !== null,
        disconnectedAtTick: null,
        botTakeover: slots[1].isBot,
        lastBroadcastGraceSec: -1
      }
    ];
  }

  public start(): void {
    // Send initial fresh team views immediately
    this.sendTeamSnapshot(0, true);
    this.sendTeamSnapshot(1, true);
    if (this.tickMs > 0) {
      this.timer = setInterval(() => this.stepOnce(), this.tickMs);
    }
  }

  public stepOnce(): void {
    // Check disconnect grace periods
    for (const b of this.bindings) {
      if (!b.connected && !b.botTakeover && b.disconnectedAtTick !== null) {
        const elapsed = this.sim.tick - b.disconnectedAtTick;
        const leftSec = Math.max(0, Math.ceil((RECONNECT_GRACE_TICKS - elapsed) / TICK_RATE));
        if (elapsed >= RECONNECT_GRACE_TICKS) {
          b.botTakeover = true;
          this.sim.enableBotForSlot(b.slot);
          this.notifyOpponentStatus(b, true, 0);
        } else if (leftSec !== b.lastBroadcastGraceSec) {
          b.lastBroadcastGraceSec = leftSec;
          this.notifyOpponentStatus(b, false, leftSec);
        }
      }
    }

    this.sim.step();

    // Broadcast full team views at 15 Hz (every 2 ticks) or immediately on match end
    if (this.sim.tick % 2 === 0 || this.sim.matchResult !== 'ongoing') {
      this.sendTeamSnapshot(0, false);
      this.sendTeamSnapshot(1, false);
    }

    if (this.sim.matchResult !== 'ongoing' && !this.endedNotified) {
      this.endedNotified = true;
      this.stopLoop();
      this.onMatchEnd();
    }
  }

  public handleCommand(slot: SlotId, cmd: Omit<PlayerCommand, 'slot'>): void {
    const b = this.bindings[slot];
    if (!b.connected || b.botTakeover) return;
    if (typeof cmd.seq !== 'number' || !Number.isFinite(cmd.seq)) return;
    this.sim.queueCommand(
      {
        slot,
        seq: cmd.seq,
        intent: cmd.intent,
        ...(typeof cmd.x === 'number' && Number.isFinite(cmd.x) ? { x: cmd.x } : {}),
        ...(typeof cmd.y === 'number' && Number.isFinite(cmd.y) ? { y: cmd.y } : {}),
        ...(typeof cmd.targetId === 'number' && Number.isFinite(cmd.targetId) ? { targetId: cmd.targetId } : {})
      },
      this.sim.tick
    );
  }

  public handleDisconnect(slot: SlotId): void {
    const b = this.bindings[slot];
    b.socket = null;
    if (!b.connected) return;
    b.connected = false;
    b.disconnectedAtTick = this.sim.tick;
    b.lastBroadcastGraceSec = Math.ceil(RECONNECT_GRACE_TICKS / TICK_RATE);

    // Stop hero immediately on disconnect
    const stopSeq = Math.max(this.sim.lastSeq[slot] + 1, ++this.clientSeq + 1_000_000);
    this.sim.queueCommand({ slot, seq: stopSeq, intent: 'stop' }, this.sim.tick);

    this.notifyOpponentStatus(b, false, b.lastBroadcastGraceSec);
  }

  public handleReconnect(slot: SlotId, socket: WebSocket): boolean {
    const b = this.bindings[slot];
    if (b.botTakeover) return false;
    b.socket = socket;
    b.connected = true;
    b.disconnectedAtTick = null;
    b.lastBroadcastGraceSec = -1;
    this.notifyOpponentStatus(b, false, 0);
    this.sendTeamSnapshot(slot, true);
    return true;
  }

  public sendTeamSnapshot(slot: SlotId, resetInterpolation: boolean): void {
    const b = this.bindings[slot];
    if (!b.socket || b.socket.readyState !== 1) return;
    const snap = this.sim.getTeamView(b.team);
    if (resetInterpolation) snap.resetInterpolation = true;
    const msg: S2CMessage = { type: 'snapshot', snapshot: snap };
    b.socket.send(JSON.stringify(msg));
  }

  private notifyOpponentStatus(disconnected: SlotBinding, botTakeover: boolean, graceSecondsLeft: number): void {
    const other: SlotBinding = this.bindings[disconnected.slot === 0 ? 1 : 0];
    if (!other.socket || other.socket.readyState !== 1) return;
    const msg: S2CMessage = {
      type: 'opponent_status',
      slot: disconnected.slot,
      connected: disconnected.connected,
      botTakeover,
      graceSecondsLeft
    };
    other.socket.send(JSON.stringify(msg));
  }

  public stopLoop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public dispose(): void {
    this.stopLoop();
  }
}
