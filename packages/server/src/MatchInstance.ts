import {
  RECONNECT_GRACE_TICKS,
  RiftSimulation,
  TICK_MS,
  TICK_RATE,
  type PlayerCommand,
  type S2CMessage,
  type SimEvent,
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
  lastGraceSec: number;
}

export class MatchInstance {
  public readonly sim: RiftSimulation;
  public readonly bindings: SlotBinding[];
  private timer: NodeJS.Timeout | null = null;
  private onMatchEnd: () => void;
  private tickMs: number;
  private ended = false;
  private pendingEvents: Record<Team, SimEvent[]> = { blue: [], red: [] };

  constructor(
    seed: number,
    slots: SlotConfig[],
    tokens: string[],
    sockets: Array<WebSocket | null>,
    onMatchEnd: () => void,
    tickMs: number = TICK_MS
  ) {
    this.sim = new RiftSimulation({ seed, slots });
    this.onMatchEnd = onMatchEnd;
    this.tickMs = tickMs;
    this.bindings = slots.map((cfg, slot) => ({
      slot,
      team: cfg.team,
      reconnectToken: tokens[slot] ?? '',
      socket: sockets[slot] ?? null,
      connected: (sockets[slot] ?? null) !== null,
      disconnectedAtTick: null,
      botTakeover: cfg.isBot,
      lastGraceSec: -1
    }));
  }

  public start(): void {
    this.broadcastAll(true);
    if (this.tickMs > 0) {
      this.timer = setInterval(() => this.stepOnce(), this.tickMs);
    }
  }

  public stepOnce(): void {
    this.sim.step();

    for (const b of this.bindings) {
      if (!b.connected && !b.botTakeover && b.disconnectedAtTick !== null) {
        const elapsed = this.sim.tick - b.disconnectedAtTick;
        const left = Math.max(0, Math.ceil((RECONNECT_GRACE_TICKS - elapsed) / TICK_RATE));
        if (elapsed >= RECONNECT_GRACE_TICKS) {
          b.botTakeover = true;
          this.sim.enableBotForSlot(b.slot);
          this.broadcastStatus(b, true, 0);
        } else if (left !== b.lastGraceSec) {
          b.lastGraceSec = left;
          this.broadcastStatus(b, false, left);
        }
      }
    }

    if (this.sim.tick % 2 === 0 || this.sim.matchResult !== 'ongoing') {
      this.broadcastAll(false);
    } else if (this.sim.lastTickEvents.length) {
      // Snapshots run at half the simulation rate. Filter using vision at
      // the time of the event before retaining it for the next broadcast.
      this.pendingEvents.blue = this.sim.getTeamSnapshot('blue').events;
      this.pendingEvents.red = this.sim.getTeamSnapshot('red').events;
    }

    if (this.sim.matchResult !== 'ongoing' && !this.ended) {
      this.ended = true;
      this.stopLoop();
      this.onMatchEnd();
    }
  }

  public handleCommand(slot: SlotId, cmd: Omit<PlayerCommand, 'slot'>): void {
    const b = this.bindings[slot];
    if (!b || !b.connected || b.botTakeover) return;
    if (!Number.isSafeInteger(cmd?.seq) || cmd.seq < 0 || cmd.seq > 0xffffffff) return;
    this.sim.queueCommand({ ...cmd, slot }, this.sim.tick);
  }

  public handleDisconnect(slot: SlotId): void {
    const b = this.bindings[slot];
    if (!b) return;
    b.socket = null;
    if (!b.connected) return;
    b.connected = false;
    if (this.ended) return;
    b.disconnectedAtTick = this.sim.tick;
    b.lastGraceSec = Math.ceil(RECONNECT_GRACE_TICKS / TICK_RATE);
    this.sim.cancelSlotInput(slot);
    this.broadcastStatus(b, false, b.lastGraceSec);
  }

  public handleReconnect(slot: SlotId, socket: WebSocket): boolean {
    const b = this.bindings[slot];
    if (!b || b.connected || b.botTakeover) return false;
    b.socket = socket;
    b.connected = true;
    b.disconnectedAtTick = null;
    b.lastGraceSec = -1;
    this.broadcastStatus(b, false, 0);
    return true;
  }

  public sendToSlot(slot: SlotId, resetInterpolation: boolean): void {
    const b = this.bindings[slot];
    if (!b || !b.socket || b.socket.readyState !== 1) return;
    const snap = this.sim.getTeamSnapshot(b.team, false);
    if (resetInterpolation) snap.resetInterpolation = true;
    const msg: S2CMessage = { type: 'snapshot', snapshot: snap };
    b.socket.send(JSON.stringify(msg));
  }

  private broadcastAll(resetInterpolation: boolean): void {
    // Serialize once per team for efficiency & strict FoW isolation
    const blueSnap = this.sim.getTeamSnapshot('blue');
    const redSnap = this.sim.getTeamSnapshot('red');
    blueSnap.events.unshift(...this.pendingEvents.blue);
    redSnap.events.unshift(...this.pendingEvents.red);
    this.pendingEvents = { blue: [], red: [] };
    if (resetInterpolation) {
      blueSnap.resetInterpolation = true;
      redSnap.resetInterpolation = true;
    }
    const bluePayload = JSON.stringify({ type: 'snapshot', snapshot: blueSnap } satisfies S2CMessage);
    const redPayload = JSON.stringify({ type: 'snapshot', snapshot: redSnap } satisfies S2CMessage);
    for (const b of this.bindings) {
      if (b.socket && b.socket.readyState === 1) {
        b.socket.send(b.team === 'blue' ? bluePayload : redPayload);
      }
    }
  }

  private broadcastStatus(target: SlotBinding, botTakeover: boolean, graceSecondsLeft: number): void {
    const payload = JSON.stringify({
      type: 'player_status',
      slot: target.slot,
      connected: target.connected,
      botTakeover,
      graceSecondsLeft
    } satisfies S2CMessage);
    for (const b of this.bindings) {
      if (b.slot !== target.slot && b.socket && b.socket.readyState === 1) {
        b.socket.send(payload);
      }
    }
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
