import { randomBytes } from 'node:crypto';
import {
  ALL_CHAMPIONS,
  ALL_SUMMONER_SPELLS,
  CHAMPION_SPECS,
  CHAMPIONS_BY_ROLE,
  ROLE_BY_CHAMPION,
  TICK_MS,
  type BotDifficulty,
  type C2SMessage,
  type ChampionId,
  type Role,
  type RoomSlotInfo,
  type RoomStateInfo,
  type S2CMessage,
  type SlotConfig,
  type SlotId,
  type SummonerSpellId,
  type Team
} from '@glasswake/shared';
import type { WebSocket } from 'ws';
import { MatchInstance } from './MatchInstance.js';

interface RoomSlot {
  slot: SlotId;
  team: Team;
  role: Role;
  champion: ChampionId;
  isBot: boolean;
  connected: boolean;
  ready: boolean;
  playerName: string;
  spellD: SummonerSpellId;
  spellF: SummonerSpellId;
  reconnectToken: string;
  socket: WebSocket | null;
}

export interface RoomRecord {
  roomCode: string;
  phase: 'lobby' | 'playing' | 'ended';
  seed: number;
  botDifficulty: BotDifficulty;
  slots: RoomSlot[];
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

function isValidDifficulty(v: unknown): v is BotDifficulty {
  return v === 'easy' || v === 'normal' || v === 'hard';
}

function send(ws: WebSocket | null, msg: S2CMessage): void {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function createInitial10Slots(): RoomSlot[] {
  const roles: Role[] = ['top', 'jungle', 'mid', 'adc', 'support'];
  const slots: RoomSlot[] = [];
  for (const team of ['blue', 'red'] as const) {
    const pickIdx = team === 'blue' ? 0 : 1;
    for (let i = 0; i < roles.length; i++) {
      const role = roles[i]!;
      const champion = CHAMPIONS_BY_ROLE[role][pickIdx];
      const spec = CHAMPION_SPECS[champion];
      slots.push({
        slot: (team === 'blue' ? 0 : 5) + i,
        team,
        role,
        champion,
        isBot: true,
        connected: false,
        ready: true,
        playerName: `${spec.name} Bot`,
        spellD: spec.defaultD,
        spellF: spec.defaultF,
        reconnectToken: makeToken(),
        socket: null
      });
    }
  }
  return slots;
}

export class RoomManager {
  public rooms = new Map<string, RoomRecord>();
  private socketMeta = new WeakMap<WebSocket, { roomCode: string; slot: SlotId }>();
  private tickMs: number;

  constructor(tickMs: number = TICK_MS) {
    this.tickMs = tickMs;
  }

  public toRoomState(room: RoomRecord): RoomStateInfo {
    const slots: RoomSlotInfo[] = room.slots.map((s) => ({
      slot: s.slot,
      team: s.team,
      role: s.role,
      champion: s.champion,
      isBot: room.match?.bindings[s.slot]?.botTakeover ?? s.isBot,
      connected: s.connected,
      ready: s.isBot ? true : s.ready,
      playerName: s.isBot ? `${CHAMPION_SPECS[s.champion].name} Bot` : s.playerName,
      spellD: s.spellD,
      spellF: s.spellF
    }));
    return {
      roomCode: room.roomCode,
      phase: room.phase,
      seed: room.seed,
      botDifficulty: room.botDifficulty,
      slots
    };
  }

  private broadcastRoom(room: RoomRecord): void {
    const state = this.toRoomState(room);
    for (const s of room.slots) send(s.socket, { type: 'room_state', room: state });
  }

  private resolveSpellPair(
    currentD: SummonerSpellId,
    currentF: SummonerSpellId,
    reqD?: SummonerSpellId,
    reqF?: SummonerSpellId
  ): { d: SummonerSpellId; f: SummonerSpellId } {
    const valid = (s: SummonerSpellId | undefined): s is SummonerSpellId =>
      Boolean(s && ALL_SUMMONER_SPELLS.includes(s));
    let d = valid(reqD) ? reqD : currentD;
    let f = valid(reqF) ? reqF : currentF;
    if (d === f) {
      if (valid(reqD) && !valid(reqF)) f = currentD;
      else if (valid(reqF) && !valid(reqD)) d = currentF;
      if (d === f) f = d === 'flash' ? 'ignite' : 'flash';
    }
    return { d, f };
  }

  private ensureNoTeamDuplicateBot(room: RoomRecord, team: Team, ownerSlot: SlotId, champion: ChampionId): void {
    const conflictBot = room.slots.find(
      (s) => s.team === team && s.slot !== ownerSlot && s.isBot && s.champion === champion
    );
    if (!conflictBot) return;
    const used = new Set(room.slots.filter((s) => s.team === team && s.slot !== conflictBot.slot).map((s) => s.champion));
    const replacement =
      ALL_CHAMPIONS.find((c) => !used.has(c) && ROLE_BY_CHAMPION[c] === conflictBot.role) ??
      ALL_CHAMPIONS.find((c) => !used.has(c));
    if (replacement) {
      const spec = CHAMPION_SPECS[replacement];
      conflictBot.champion = replacement;
      conflictBot.playerName = `${spec.name} Bot`;
      conflictBot.spellD = spec.defaultD;
      conflictBot.spellF = spec.defaultF;
    }
  }

  private claimSlot(
    room: RoomRecord,
    team: Team,
    requestedChampion: ChampionId,
    ws: WebSocket,
    name: string,
    spellD?: SummonerSpellId,
    spellF?: SummonerSpellId
  ): RoomSlot | null {
    const humanTaken = new Set(room.slots.filter((s) => s.team === team && !s.isBot).map((s) => s.champion));
    let champion: ChampionId = ALL_CHAMPIONS.includes(requestedChampion) ? requestedChampion : CHAMPIONS_BY_ROLE.mid[team === 'blue' ? 0 : 1];
    if (humanTaken.has(champion)) {
      const fallback = ALL_CHAMPIONS.find((c) => !humanTaken.has(c));
      if (fallback) champion = fallback;
    }

    const desiredRole = ROLE_BY_CHAMPION[champion];
    let pick = room.slots.find((s) => s.team === team && s.role === desiredRole && s.isBot);
    if (!pick) pick = room.slots.find((s) => s.team === team && s.isBot);
    if (!pick) return null;

    const spec = CHAMPION_SPECS[champion];
    const spells = this.resolveSpellPair(spec.defaultD, spec.defaultF, spellD, spellF);
    pick.champion = champion;
    pick.isBot = false;
    pick.connected = true;
    pick.ready = false;
    pick.socket = ws;
    // A seat can be reclaimed in the lobby. Never reuse its previous owner's token.
    pick.reconnectToken = makeToken();
    pick.playerName = name.slice(0, 16);
    pick.spellD = spells.d;
    pick.spellF = spells.f;
    this.ensureNoTeamDuplicateBot(room, team, pick.slot, champion);
    return pick;
  }

  public handleMessage(ws: WebSocket, msg: C2SMessage): void {
    // Allow RTT ping/pong at any time (lobby, match, ended)
    if (msg.type === 'net_ping') {
      send(ws, { type: 'net_pong', clientTime: Number(msg.clientTime) || 0 });
      return;
    }

    if (this.socketMeta.has(ws) && (msg.type === 'create_room' || msg.type === 'join_room' || msg.type === 'reconnect')) {
      send(ws, { type: 'error', message: 'Already in a room' });
      return;
    }
    switch (msg.type) {
      case 'create_room': {
        let code = makeRoomCode();
        while (this.rooms.has(code)) code = makeRoomCode();
        const room: RoomRecord = {
          roomCode: code,
          phase: 'lobby',
          seed: typeof msg.seed === 'number' && Number.isFinite(msg.seed) ? msg.seed | 0 : 2026,
          botDifficulty: isValidDifficulty(msg.botDifficulty) ? msg.botDifficulty : 'normal',
          slots: createInitial10Slots(),
          match: null
        };
        const slot = this.claimSlot(
          room,
          msg.team,
          msg.champion,
          ws,
          msg.playerName ?? 'Summoner',
          msg.spellD,
          msg.spellF
        )!;
        this.rooms.set(code, room);
        this.socketMeta.set(ws, { roomCode: code, slot: slot.slot });
        send(ws, {
          type: 'room_joined',
          roomCode: code,
          slot: slot.slot,
          team: slot.team,
          reconnectToken: slot.reconnectToken,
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
        const team: Team = msg.team ?? 'red';
        const champ: ChampionId = msg.champion ?? 'yasuo';
        const slot = this.claimSlot(
          room,
          team,
          champ,
          ws,
          msg.playerName ?? 'Challenger',
          msg.spellD,
          msg.spellF
        );
        if (!slot) {
          send(ws, { type: 'error', message: `${team.toUpperCase()} team is full` });
          return;
        }
        this.socketMeta.set(ws, { roomCode: room.roomCode, slot: slot.slot });
        send(ws, {
          type: 'room_joined',
          roomCode: room.roomCode,
          slot: slot.slot,
          team: slot.team,
          reconnectToken: slot.reconnectToken,
          room: this.toRoomState(room)
        });
        this.broadcastRoom(room);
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
        if (slotObj.connected) {
          send(ws, { type: 'error', message: 'Player already connected' });
          return;
        }
        if (room.match && !room.match.handleReconnect(slotObj.slot, ws)) {
          send(ws, { type: 'error', message: 'Slot taken over by bot after timeout' });
          return;
        }
        slotObj.socket = ws;
        slotObj.connected = true;
        slotObj.isBot = false;
        this.socketMeta.set(ws, { roomCode: room.roomCode, slot: slotObj.slot });
        if (room.match) {
          send(ws, { type: 'match_started', room: this.toRoomState(room), slot: slotObj.slot, team: slotObj.team });
          room.match.sendToSlot(slotObj.slot, true);
        } else {
          send(ws, {
            type: 'room_joined',
            roomCode: room.roomCode,
            slot: slotObj.slot,
            team: slotObj.team,
            reconnectToken: slotObj.reconnectToken,
            room: this.toRoomState(room)
          });
          this.broadcastRoom(room);
        }
        break;
      }

      case 'update_slot': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'lobby') return;
        let cur = room.slots[meta.slot];
        if (!cur || cur.socket !== ws) return;

        const nextChamp: ChampionId =
          msg.champion && ALL_CHAMPIONS.includes(msg.champion) ? msg.champion : cur.champion;
        const nextTeam: Team = msg.team === 'blue' || msg.team === 'red' ? msg.team : cur.team;

        // Prevent duplicate human champion on the same team
        const dupHuman = room.slots.find(
          (s) => s.team === nextTeam && !s.isBot && s.slot !== cur!.slot && s.champion === nextChamp
        );
        if (dupHuman) {
          send(ws, { type: 'error', message: 'Champion already taken on your team' });
          return;
        }

        let movedSlot = false;
        if (nextTeam !== cur.team) {
          const desiredRole = ROLE_BY_CHAMPION[nextChamp];
          const target =
            room.slots.find((s) => s.team === nextTeam && s.role === desiredRole && s.isBot) ??
            room.slots.find((s) => s.team === nextTeam && s.isBot);
          if (!target) {
            send(ws, { type: 'error', message: `${nextTeam.toUpperCase()} team is full` });
            return;
          }
          // Preserve human info & reconnectToken, return vacated slot to an unused bot champion
          const name = cur.playerName;
          const token = cur.reconnectToken;
          const prevD = cur.spellD;
          const prevF = cur.spellF;
          const prevReady = cur.ready;
          const oldTeam = cur.team;
          const oldPickIdx = oldTeam === 'blue' ? 0 : 1;
          const usedOld = new Set(room.slots.filter((s) => s.team === oldTeam && s.slot !== cur!.slot).map((s) => s.champion));
          const oldDefChamp =
            (!usedOld.has(CHAMPIONS_BY_ROLE[cur.role][oldPickIdx])
              ? CHAMPIONS_BY_ROLE[cur.role][oldPickIdx]
              : ALL_CHAMPIONS.find((c) => !usedOld.has(c))) ?? CHAMPIONS_BY_ROLE[cur.role][oldPickIdx];
          const oldDefSpec = CHAMPION_SPECS[oldDefChamp];
          cur.champion = oldDefChamp;
          cur.isBot = true;
          cur.connected = false;
          cur.ready = true;
          cur.socket = null;
          cur.reconnectToken = makeToken();
          cur.playerName = `${oldDefSpec.name} Bot`;
          cur.spellD = oldDefSpec.defaultD;
          cur.spellF = oldDefSpec.defaultF;

          target.isBot = false;
          target.connected = true;
          target.ready = prevReady;
          target.socket = ws;
          target.playerName = name;
          target.reconnectToken = token;
          target.spellD = prevD;
          target.spellF = prevF;
          this.socketMeta.set(ws, { roomCode: room.roomCode, slot: target.slot });
          cur = target;
          movedSlot = true;
        }

        cur.champion = nextChamp;
        this.ensureNoTeamDuplicateBot(room, cur.team, cur.slot, nextChamp);
        const spells = this.resolveSpellPair(cur.spellD, cur.spellF, msg.spellD, msg.spellF);
        cur.spellD = spells.d;
        cur.spellF = spells.f;

        if (movedSlot) {
          send(ws, {
            type: 'room_joined',
            roomCode: room.roomCode,
            slot: cur.slot,
            team: cur.team,
            reconnectToken: cur.reconnectToken,
            room: this.toRoomState(room)
          });
        }
        this.broadcastRoom(room);
        break;
      }

      case 'set_ready': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'lobby') return;
        const cur = room.slots[meta.slot];
        if (!cur || cur.socket !== ws) return;
        cur.ready = Boolean(msg.ready);
        this.broadcastRoom(room);
        break;
      }

      case 'set_difficulty': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'lobby') return;
        if (!isValidDifficulty(msg.botDifficulty)) return;
        room.botDifficulty = msg.botDifficulty;
        this.broadcastRoom(room);
        break;
      }

      case 'chat': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room) return;
        const cur = room.slots[meta.slot];
        if (!cur || cur.socket !== ws) return;
        const text = String(msg.text ?? '').trim().slice(0, 140);
        if (!text) return;
        const all = Boolean(msg.all);
        const payload: S2CMessage = {
          type: 'chat',
          sender: cur.playerName,
          team: cur.team,
          text,
          all,
          timestamp: Date.now()
        };
        for (const s of room.slots) {
          if (all || s.team === cur.team) send(s.socket, payload);
        }
        break;
      }

      case 'start_match': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'lobby') return;
        this.startMatch(room);
        break;
      }

      case 'rematch': {
        const meta = this.socketMeta.get(ws);
        if (!meta) return;
        const room = this.rooms.get(meta.roomCode);
        if (!room || room.phase !== 'ended') return;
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
        room.match.sendToSlot(meta.slot, true);
        break;
      }
    }
  }

  private startMatch(room: RoomRecord): void {
    room.match?.dispose();
    room.match = null;
    room.phase = 'playing';
    for (const s of room.slots) {
      if (!s.connected) {
        s.isBot = true;
        s.ready = true;
        s.playerName = `${CHAMPION_SPECS[s.champion].name} Bot`;
      }
    }

    const cfg: SlotConfig[] = room.slots.map((s) => ({
      team: s.team,
      role: s.role,
      champion: s.champion,
      isBot: s.isBot,
      spellD: s.spellD,
      spellF: s.spellF,
      playerName: s.playerName
    }));

    const state = this.toRoomState(room);
    for (const s of room.slots) {
      send(s.socket, { type: 'match_started', room: state, slot: s.slot, team: s.team });
    }

    room.match = new MatchInstance(
      room.seed,
      cfg,
      room.slots.map((s) => s.reconnectToken),
      room.slots.map((s) => s.socket),
      () => {
        room.phase = 'ended';
      },
      this.tickMs,
      room.botDifficulty
    );
    room.match.start();
  }

  public handleClose(ws: WebSocket): void {
    const meta = this.socketMeta.get(ws);
    if (!meta) return;
    this.socketMeta.delete(ws);
    const room = this.rooms.get(meta.roomCode);
    if (!room) return;
    const s = room.slots[meta.slot];
    if (!s || s.socket !== ws) return;
    s.socket = null;
    s.connected = false;
    if (room.match) {
      room.match.handleDisconnect(meta.slot);
    } else if (room.phase === 'lobby') {
      s.isBot = true;
      s.ready = true;
      this.broadcastRoom(room);
    }
  }

  public disposeAll(): void {
    for (const r of this.rooms.values()) r.match?.dispose();
    this.rooms.clear();
  }
}
