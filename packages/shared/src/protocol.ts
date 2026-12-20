import type { HeroId, SlotId, Team } from './constants.js';
import type { PlayerCommand, TeamSnapshot } from './types.js';

export interface RoomSlotInfo {
  slot: SlotId;
  team: Team;
  hero: HeroId;
  isBot: boolean;
  connected: boolean;
  playerName: string;
}

export interface RoomStateInfo {
  roomCode: string;
  phase: 'lobby' | 'playing' | 'ended';
  seed: number;
  slots: [RoomSlotInfo, RoomSlotInfo];
}

export type C2SMessage =
  | { type: 'create_room'; hero: HeroId; team: Team; playerName?: string; seed?: number; vsBot?: boolean }
  | { type: 'join_room'; roomCode: string; playerName?: string }
  | { type: 'reconnect'; roomCode: string; reconnectToken: string }
  | { type: 'update_slot'; hero?: HeroId; team?: Team; isBot?: boolean }
  | { type: 'start_match' }
  | { type: 'rematch'; swapHeroes?: boolean }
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
  | { type: 'snapshot'; snapshot: TeamSnapshot }
  | { type: 'opponent_status'; slot: SlotId; connected: boolean; botTakeover: boolean; graceSecondsLeft: number }
  | { type: 'error'; message: string };
