import {
  createDefault5v5Slots,
  RiftSimulation,
  TICK_MS,
  type ChampionId,
  type PlayerCommand,
  type RiftSnapshot,
  type RoomStateInfo,
  type SlotId,
  type SummonerSpellId,
  type Team
} from '@glasswake/shared';

export interface TransportMeta {
  mode: 'solo' | 'mp';
  slot: SlotId;
  team: Team;
  champion: ChampionId;
  paused: boolean;
}

export interface PlayerStatusMsg {
  slot: SlotId;
  connected: boolean;
  botTakeover: boolean;
  graceSecondsLeft: number;
}

export interface IGameTransport {
  onSnapshot: ((snap: RiftSnapshot) => void) | null;
  onRoomState: ((room: RoomStateInfo) => void) | null;
  onMatchStarted: ((meta: TransportMeta) => void) | null;
  onPlayerStatus: ((st: PlayerStatusMsg) => void) | null;
  onError: ((msg: string) => void) | null;
  getMeta(): TransportMeta;
  sendCommand(cmd: Omit<PlayerCommand, 'slot'>): void;
  rematch(): void;
  dispose(): void;
}

export class LocalRiftTransport implements IGameTransport {
  public onSnapshot: ((snap: RiftSnapshot) => void) | null = null;
  public onRoomState: ((room: RoomStateInfo) => void) | null = null;
  public onMatchStarted: ((meta: TransportMeta) => void) | null = null;
  public onPlayerStatus: ((st: PlayerStatusMsg) => void) | null = null;
  public onError: ((msg: string) => void) | null = null;

  private sim: RiftSimulation;
  private slot: SlotId;
  private team: Team;
  private champion: ChampionId;
  private spellD?: SummonerSpellId;
  private spellF?: SummonerSpellId;
  private practiceMode: boolean;
  private seed: number;
  private paused = false;
  private rafId: number | null = null;
  private lastMs = 0;
  private accum = 0;
  private visHandler: () => void;

  constructor(
    team: Team,
    champion: ChampionId,
    seed = 2026,
    spellD?: SummonerSpellId,
    spellF?: SummonerSpellId,
    practiceMode = false
  ) {
    this.team = team;
    this.champion = champion;
    this.spellD = spellD;
    this.spellF = spellF;
    this.practiceMode = practiceMode;
    this.seed = seed | 0;
    const roleIdx = { garen: 0, lee_sin: 1, ahri: 2, ezreal: 3, lux: 4 }[champion];
    this.slot = (team === 'blue' ? 0 : 5) + roleIdx;
    this.sim = this.makeSim();
    this.visHandler = () => {
      this.paused = document.hidden;
      if (!this.paused) {
        this.lastMs = performance.now();
        this.accum = 0;
      }
    };
    document.addEventListener('visibilitychange', this.visHandler);
  }

  private makeSim(): RiftSimulation {
    return new RiftSimulation({
      seed: this.seed,
      slots: createDefault5v5Slots(this.team, this.champion, this.slot, this.spellD, this.spellF),
      practiceMode: this.practiceMode,
      disableBots: this.practiceMode
    });
  }

  public start(): void {
    this.lastMs = performance.now();
    this.onMatchStarted?.(this.getMeta());
    this.onSnapshot?.(this.sim.getTeamSnapshot(this.team));
    const loop = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - this.lastMs));
      this.lastMs = now;
      if (!this.paused && this.sim.matchResult === 'ongoing') {
        this.accum += dt;
        let frame: RiftSnapshot | undefined;
        while (this.accum >= TICK_MS) {
          this.accum -= TICK_MS;
          this.sim.step();
          const snap = this.sim.getTeamSnapshot(this.team);
          if (frame) snap.events.unshift(...frame.events);
          frame = snap;
          if (this.sim.matchResult !== 'ongoing') break;
        }
        if (frame) this.onSnapshot?.(frame);
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public getMeta(): TransportMeta {
    return { mode: 'solo', slot: this.slot, team: this.team, champion: this.champion, paused: this.paused };
  }

  public sendCommand(cmd: Omit<PlayerCommand, 'slot'>): void {
    if (this.paused || this.sim.matchResult !== 'ongoing') return;
    this.sim.queueCommand({ ...cmd, slot: this.slot }, this.sim.tick);
  }

  public rematch(): void {
    this.seed = (this.seed + 1) | 0;
    this.accum = 0;
    this.sim = this.makeSim();
    this.onMatchStarted?.(this.getMeta());
    this.onSnapshot?.(this.sim.getTeamSnapshot(this.team));
  }

  public dispose(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    document.removeEventListener('visibilitychange', this.visHandler);
  }
}
