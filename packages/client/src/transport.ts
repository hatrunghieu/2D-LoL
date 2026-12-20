import {
  otherHero,
  Simulation,
  TICK_MS,
  type HeroId,
  type PlayerCommand,
  type ReplayData,
  type RoomStateInfo,
  type SlotId,
  type Team,
  type TeamSnapshot
} from '@glasswake/shared';

export interface TransportMeta {
  mode: 'solo' | 'mp';
  slot: SlotId;
  team: Team;
  hero: HeroId;
  seed: number;
  paused: boolean;
}

export interface OpponentStatus {
  slot: SlotId;
  connected: boolean;
  botTakeover: boolean;
  graceSecondsLeft: number;
}

export interface IGameTransport {
  onSnapshot: ((snap: TeamSnapshot) => void) | null;
  onRoomState: ((room: RoomStateInfo) => void) | null;
  onMatchStarted: ((meta: TransportMeta) => void) | null;
  onOpponentStatus: ((status: OpponentStatus) => void) | null;
  onError: ((msg: string) => void) | null;

  getMeta(): TransportMeta;
  sendCommand(cmd: Omit<PlayerCommand, 'slot'>): void;
  rematch(): void;
  swapHeroes(): void;
  exportReplay(): ReplayData | null;
  dispose(): void;
}

/**
 * Local 0ms simulation transport running at 30 Hz via fixed-timestep accumulator.
 * Pauses cleanly when tab visibility becomes hidden.
 */
export class LocalSimTransport implements IGameTransport {
  public onSnapshot: ((snap: TeamSnapshot) => void) | null = null;
  public onRoomState: ((room: RoomStateInfo) => void) | null = null;
  public onMatchStarted: ((meta: TransportMeta) => void) | null = null;
  public onOpponentStatus: ((status: OpponentStatus) => void) | null = null;
  public onError: ((msg: string) => void) | null = null;

  private sim: Simulation;
  private slot: SlotId = 0;
  private team: Team;
  private hero: HeroId;
  private seed: number;
  private paused = false;
  private accumMs = 0;
  private lastFrameMs = 0;
  private rafId: number | null = null;
  private visibilityHandler: () => void;

  constructor(hero: HeroId, team: Team, seed: number) {
    this.hero = hero;
    this.team = team;
    this.seed = seed | 0;
    this.sim = this.createSim(this.hero, this.team, this.seed);

    this.visibilityHandler = () => {
      this.paused = document.hidden;
      if (!this.paused) {
        this.lastFrameMs = performance.now();
        this.accumMs = 0;
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private createSim(playerHero: HeroId, playerTeam: Team, seed: number): Simulation {
    const enemyTeam: Team = playerTeam === 'west' ? 'east' : 'west';
    const enemyHero = otherHero(playerHero);
    return new Simulation({
      seed,
      slots: [
        { team: playerTeam, hero: playerHero, isBot: false },
        { team: enemyTeam, hero: enemyHero, isBot: true }
      ]
    });
  }

  public start(): void {
    this.lastFrameMs = performance.now();
    this.onMatchStarted?.(this.getMeta());
    this.onSnapshot?.(this.sim.getTeamView(this.team));
    const loop = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - this.lastFrameMs));
      this.lastFrameMs = now;
      if (!this.paused && this.sim.matchResult === 'ongoing') {
        this.accumMs += dt;
        let stepped = false;
        while (this.accumMs >= TICK_MS) {
          this.accumMs -= TICK_MS;
          this.sim.step();
          stepped = true;
          if (this.sim.matchResult !== 'ongoing') break;
        }
        if (stepped) {
          this.onSnapshot?.(this.sim.getTeamView(this.team));
        }
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public getMeta(): TransportMeta {
    return {
      mode: 'solo',
      slot: this.slot,
      team: this.team,
      hero: this.hero,
      seed: this.seed,
      paused: this.paused
    };
  }

  public sendCommand(cmd: Omit<PlayerCommand, 'slot'>): void {
    if (this.paused || this.sim.matchResult !== 'ongoing') return;
    this.sim.queueCommand({ ...cmd, slot: this.slot }, this.sim.tick);
  }

  public rematch(): void {
    this.accumMs = 0;
    this.sim = this.createSim(this.hero, this.team, this.seed);
    const snap = this.sim.getTeamView(this.team);
    snap.resetInterpolation = true;
    this.onMatchStarted?.(this.getMeta());
    this.onSnapshot?.(snap);
  }

  /** Keeps seed and player side fixed while swapping Brin <-> Sela. */
  public swapHeroes(): void {
    this.hero = otherHero(this.hero);
    this.rematch();
  }

  public exportReplay(): ReplayData {
    return this.sim.exportReplay();
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener('visibilitychange', this.visibilityHandler);
  }
}
