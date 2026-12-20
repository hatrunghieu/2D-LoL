import { randomBytes } from 'node:crypto';
import {
  oppositeTeam,
  otherHero,
  TICK_MS,
  type C2SMessage,
  type HeroId,
  type RoomSlotInfo,
  type RoomStateInfo,
  type S2CMessage,
  type SlotConfig,
  type SlotId,
  type Team
} from '@glasswake/shared';
import type { WebSocket } from 'ws';
import { MatchInstance } from './MatchInstance.js';

interface RoomSlot {
  slot: SlotId;
  team: Team;
  hero: HeroId;
  isBot: boolean;
  connected: boolean;
  playerName: string;
  reconnectToken: string;
  socket: WebSocket | null;
}

export interface RoomRecord {
  roomCode: string;
  phase: 'lobby' | 'playing' | 'ended';
  seed: number;
  slots: [RoomSlot, RoomSlot];
  match: MatchInstance | null;
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[buf[i]! % chars.length]!;
  return out;
}

function makeToken(): string {
  return randomBytes(16).toString('hex');
}

function send(ws: WebSocket | null, msg: S2CMessage): void {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(msg));
  }
}

export class RoomManager {
  public rooms = new Map<string, RoomRecord>();
  private socketMeta = new WeakMap<WebSocket, { roomCode: string; slot: SlotId }>();
  private tickMs: number;

  constructor(tickMs: number = TICK_MS) {
    this.tickMs = tickMs;
  }

  public toRoomState(room: RoomRecord): RoomStateInfo {
    const mapSlot = (s: RoomSlot): RoomSlotInfo => ({
      slot: s.slot,
      team: s.team,
      hero: s.hero,
      isBot: s.isBot,
      connected: s.connected,
      playerName: s.playerName
    });
    return {
      roomCode: room.roomCode,
      phase: room.phase,
      seed: room.seed,
      slots: [mapSlot(room.slots[0]), mapSlot(room.slots[1])]
    };
  }

  private broadcastRoomState(room: RoomRecord): void {
    const state = this.toRoomState(room);
    send(room.slots[0].socket, { type: 'room_state', room: state });
    send(room.slots[1].socket, { type: 'room_state', room: state });
  }

  public handleMessage(ws: WebSocket, msg: C2SMessage): void {
    switch (msg.type) {
      case 'create_room': {
        let code = makeRoomCode();
        while (this.rooms.has(code)) code = makeRoomCode();

        const p0Team: Team = msg.team;
        const p1Team: Team = oppositeTeam(p0Team);
        const p0Hero: HeroId = msg.hero;
        const p1Hero: HeroId = otherHero(p0Hero);

        const room: RoomRecord = {
          roomCode: code,
          phase: 'lobby',
          seed: typeof msg.seed === 'number' && Number.isFinite(msg.seed) ? msg.seed | 0 : 1042,
          slots: [
            {
              slot: 0,
              team: p0Team,
              hero: p0Hero,
              isBot: false,
              connected: true,
              playerName: (msg.playerName ?? 'Captain').slice(0, 16),
              reconnectToken: makeToken(),
              socket: ws
            },
            {
              slot: 1,
              team: p1Team,
              hero: p1Hero,
              isBot: Boolean(msg.vsBot),
              connected: false,
              playerName: msg.vsBot ? 'Bot' : 'Waiting...',
              reconnectToken: makeToken(),
              socket: null
            }
          ],
          match: null
        };
        this.rooms.set(code, room);
        this.socketMeta.set(ws, { roomCode: code, slot: 0 });
        send(ws, {
          type: 'room_joined',
          roomCode: code,
          slot: 0,
          team: p0Team,
          reconnectToken: room.slots[0].reconnectToken,
          room: this.toRoomState(room)
        });
        break;
      }

      case 'join_room': {
        const room = this.rooms.get(msg.roomCode.toUpperCase());
        if (!room) {
          send(ws, { type: 'error', message: `Room ${msg.roomCode} not found` });
          return;
        }
        if (room.phase !== 'lobby') {
          send(ws, { type: 'error', message: 'Match already in progress — use reconnect token' });
          return;
        }
        const s1 = room.slots[1];
        if (s1.connected) {
          send(ws, { type: 'error', message: 'Room is full' });
          return;
        }
        s1.isBot = false;
        s1.connected = true;
        s1.socket = ws;
        s1.playerName = (msg.playerName ?? 'Challenger').slice(0, 16);
        this.socketMeta.set(ws, { roomCode: room.roomCode, slot: 1 });
        send(ws, {
          type: 'room_joined',
          roomCode: room.roomCode,
          slot: 1,
          team: s1.team,
          reconnectToken: s1.reconnectToken,
          room: this.toRoomState(room)
        });
        this.broadcastRoomState(room);
        break;
      }

      case 'reconnect': {
        const room = this.rooms.get(msg.roomCode.toUpperCase());
        if (!room) {
          send(ws, { type: 'error', message: 'Room no longer exists' });
          return;
        }
        const slotObj = room.slots.find((s) => s.reconnectToken === msg.reconnectToken);
        if (!slotObj) {
          send(ws, { type: 'error', message: 'Invalid reconnect token' });
          return;
        }
        slotObj.socket = ws;
        slotObj.connected = true;
        this.socketMeta.set(ws, { roomCode: room.roomCode, slot: slotObj.slot });

        if (room.match && room.phase === 'playing') {
          const ok = room.match.handleReconnect(slotObj.slot, ws);
          if (!ok) {
            send(ws, { type: 'error', message: 'Slot was taken over by a bot after timeout' });
            return;
          }
          send(ws, {
            type: 'match_started',
            room: this.toRoomState(room),
            slot: slotObj.slot,
            team: slotObj.team
          });
          // Send fresh snapshot with resetInterpolation immediately after match_started
          room.match.sendTeamSnapshot(slotObj.slot, true);
        } else {
          send(ws, {
            type: 'room_joined',
            roomCode: room.roomCode,
            slot: slotObj.slot,
            team: slotObj.team,
            reconnectToken: slotObj.reconnectToken,
            room: this.toRoomState(room)
          });
        }
        break;
      }

      case 'update_slot': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'lobby') return;
        const s = room.slots[meta.slot];
        if (msg.hero) s.hero = msg.hero;
        if (msg.team) {
          s.team = msg.team;
          const other = room.slots[meta.slot === 0 ? 1 : 0];
          other.team = oppositeTeam(msg.team);
        }
        this.broadcastRoomState(room);
        break;
      }

      case 'start_match': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'lobby') return;
        // Fill empty second slot with bot if starting solo in MP lobby
        if (!room.slots[1].connected) {
          room.slots[1].isBot = true;
          room.slots[1].playerName = 'Bot';
        }
        this.startMatch(room);
        break;
      }

      case 'rematch': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'ended') return;
        if (msg.swapHeroes) {
          const h0 = room.slots[0].hero;
          room.slots[0].hero = room.slots[1].hero;
          room.slots[1].hero = h0;
        }
        this.startMatch(room);
        break;
      }

      case 'command': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || !room.match || room.phase !== 'playing') return;
        room.match.handleCommand(meta.slot, msg.cmd);
        break;
      }

      case 'request_snapshot': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || !room.match) return;
        room.match.sendTeamSnapshot(meta.slot, true);
        break;
      }
    }
  }

  private startMatch(room: RoomRecord): void {
    room.match?.dispose();
    room.phase = 'playing';

    const cfg: [SlotConfig, SlotConfig] = [
      { team: room.slots[0].team, hero: room.slots[0].hero, isBot: room.slots[0].isBot },
      { team: room.slots[1].team, hero: room.slots[1].hero, isBot: room.slots[1].isBot }
    ];

    const state = this.toRoomState(room);
    for (const s of room.slots) {
      send(s.socket, { type: 'match_started', room: state, slot: s.slot, team: s.team });
    }

    room.match = new MatchInstance(
      room.seed,
      cfg,
      [room.slots[0].reconnectToken, room.slots[1].reconnectToken],
      [room.slots[0].socket, room.slots[1].socket],
      () => {
        room.phase = 'ended';
      },
      this.tickMs
    );
    room.match.start();
  }

  public handleClose(ws: WebSocket): void {
    const meta = this.socketMeta.get(ws);
    if (!meta) return;
    const room = this.rooms.get(meta.roomCode);
    if (!room) return;
    const s = room.slots[meta.slot];
    if (s.socket !== ws) return; // stale socket closed after reconnect
    s.socket = null;
    s.connected = false;
    if (room.match && room.phase === 'playing') {
      room.match.handleDisconnect(meta.slot);
    } else if (room.phase === 'lobby') {
      this.broadcastRoomState(room);
    }
  }

  public disposeAll(): void {
    for (const r of this.rooms.values()) {
      r.match?.dispose();
    }
    this.rooms.clear();
  }
}
