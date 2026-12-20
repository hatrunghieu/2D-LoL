import type { BotDifficulty, ChampionId, Role, SlotId, SummonerSpellId, Team } from './constants.js';
import type { PlayerCommand, RiftSnapshot } from './types.js';

export interface RoomSlotInfo {
  slot: SlotId;
  team: Team;
  role: Role;
  champion: ChampionId;
  isBot: boolean;
  connected: boolean;
  ready?: boolean;
  playerName: string;
  spellD: SummonerSpellId;
  spellF: SummonerSpellId;
}

export interface RoomStateInfo {
  roomCode: string;
  phase: 'lobby' | 'playing' | 'ended';
  seed: number;
  botDifficulty?: BotDifficulty;
  slots: RoomSlotInfo[]; // 10 slots: 0..4 Blue, 5..9 Red
}

export type C2SMessage =
  | {
      type: 'create_room';
      champion: ChampionId;
      team: Team;
      playerName?: string;
      spellD?: SummonerSpellId;
      spellF?: SummonerSpellId;
      botDifficulty?: BotDifficulty;
      seed?: number;
    }
  | {
      type: 'join_room';
      roomCode: string;
      champion?: ChampionId;
      team?: Team;
      playerName?: string;
      spellD?: SummonerSpellId;
      spellF?: SummonerSpellId;
    }
  | { type: 'reconnect'; roomCode: string; reconnectToken: string }
  | {
      type: 'update_slot';
      champion?: ChampionId;
      team?: Team;
      spellD?: SummonerSpellId;
      spellF?: SummonerSpellId;
    }
  | { type: 'start_match' }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'set_difficulty'; botDifficulty: BotDifficulty }
  | { type: 'chat'; text: string; all?: boolean }
  | { type: 'net_ping'; clientTime: number }
  | { type: 'rematch' }
  | { type: 'command'; cmd: Omit<PlayerCommand, 'slot'> }
  | { type: 'request_snapshot' };

export type S2CMessage =
  | {
      type: 'room_joined';
      roomCode: string;
      slot: SlotId;
      team: Team;
      reconnectToken: string;
      room: RoomStateInfo;
    }
  | { type: 'room_state'; room: RoomStateInfo }
  | { type: 'match_started'; room: RoomStateInfo; slot: SlotId; team: Team }
  | { type: 'snapshot'; snapshot: RiftSnapshot }
  | { type: 'snapshot_delta'; baseTick: number; delta: Partial<RiftSnapshot> & { tick: number } }
  | { type: 'chat'; sender: string; team: Team; text: string; all: boolean; timestamp: number }
  | { type: 'net_pong'; clientTime: number }
  | { type: 'player_status'; slot: SlotId; connected: boolean; botTakeover: boolean; graceSecondsLeft: number }
  | { type: 'error'; message: string };
