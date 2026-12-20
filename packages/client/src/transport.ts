import {
  createDefault5v5Slots,
  RiftSimulation,
  ROLE_BY_CHAMPION,
  TICK_MS,
  type BotDifficulty,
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

export interface ChatMsg {
  sender: string;
  team: Team;
  text: string;
  all: boolean;
  timestamp: number;
}

export interface IGameTransport {
  onSnapshot: ((snap: RiftSnapshot) => void) | null;
  onRoomState: ((room: RoomStateInfo) => void) | null;
  onMatchStarted: ((meta: TransportMeta) => void) | null;
  onPlayerStatus: ((st: PlayerStatusMsg) => void) | null;
  onError: ((msg: string) => void) | null;
  onChat?: ((msg: ChatMsg) => void) | null;
  getMeta(): TransportMeta;
  getPingMs?(): number;
  sendCommand(cmd: Omit<PlayerCommand, 'slot'>): void;
  rematch(): void;
  dispose(): void;
}

const ROLE_INDEX = { top: 0, jungle: 1, mid: 2, adc: 3, support: 4 } as const;

export class LocalRiftTransport implements IGameTransport {
  public onSnapshot: ((snap: RiftSnapshot) => void) | null = null;
  public onRoomState: ((room: RoomStateInfo) => void) | null = null;
  public onMatchStarted: ((meta: TransportMeta) => void) | null = null;
  public onPlayerStatus: ((st: PlayerStatusMsg) => void) | null = null;
  public onError: ((msg: string) => void) | null = null;
  public onChat: ((msg: ChatMsg) => void) | null = null;

  private sim: RiftSimulation;
  private slot: SlotId;
  private team: Team;
  private champion: ChampionId;
  private spellD?: SummonerSpellId;
  private spellF?: SummonerSpellId;
  private practiceMode: boolean;
  private botDifficulty: BotDifficulty;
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
    practiceMode = false,
    botDifficulty: BotDifficulty = 'normal'
  ) {
    this.team = team;
    this.champion = champion;
    this.spellD = spellD;
    this.spellF = spellF;
    this.practiceMode = practiceMode;
    this.botDifficulty = botDifficulty;
    this.seed = seed | 0;
    const roleIdx = ROLE_INDEX[ROLE_BY_CHAMPION[champion]];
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
      disableBots: this.practiceMode,
      botDifficulty: this.botDifficulty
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

  public getPingMs(): number {
    return 0;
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
