import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { RECONNECT_GRACE_TICKS, RIFT_BUSHES, type S2CMessage } from '@glasswake/shared';
import { createServer, type GlasswakeServer } from '../src/index.js';

class TestWS {
  public ws: WebSocket;
  public messages: S2CMessage[] = [];
  private waiters: Array<(msg: S2CMessage, raw: string) => boolean> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      const raw = String(data);
      const msg = JSON.parse(raw) as S2CMessage;
      this.messages.push(msg);
      this.waiters = this.waiters.filter((fn) => !fn(msg, raw));
    });
  }

  public waitOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((res, rej) => {
      this.ws.once('open', () => res());
      this.ws.once('error', rej);
    });
  }

  public send(obj: unknown): void {
    this.ws.send(JSON.stringify(obj));
  }

  // A round trip on this socket ensures all preceding commands reached the server.
  public async sync(): Promise<void> {
    const reply = this.waitNext((m) => m.type === 'snapshot' && !!m.snapshot.resetInterpolation);
    this.send({ type: 'request_snapshot' });
    await reply;
  }

  public waitNext(pred: (m: S2CMessage) => boolean, ms = 5000): Promise<{ msg: S2CMessage; raw: string }> {
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('WS timeout')), ms);
      this.waiters.push((m, raw) => {
        if (pred(m)) {
          clearTimeout(t);
          res({ msg: m, raw });
          return true;
        }
        return false;
      });
    });
  }

  public close(): Promise<void> {
    return new Promise((res) => {
      if (this.ws.readyState === WebSocket.CLOSED) return res();
      this.ws.once('close', () => res());
      this.ws.close();
    });
  }
}

describe("5v5 Summoner's Rift multiplayer with bot backfill", () => {
  let server: GlasswakeServer | null = null;

  afterEach(async () => {
    if (server) {
      for (const ws of server.wss.clients) ws.terminate();
      await server.close();
      server = null;
    }
  });

  it('syncs 2 players + 8 bots, hides enemy in bush on the wire, reconnects cleanly, and agrees on Nexus win', async () => {
    server = createServer({ tickMs: 0 });
    const port = await server.listen(0, '127.0.0.1');
    const url = `ws://127.0.0.1:${port}/ws`;

    const cBlue = new TestWS(url);
    const cRed = new TestWS(url);
    await Promise.all([cBlue.waitOpen(), cRed.waitOpen()]);

    const blueJoinP = cBlue.waitNext((m) => m.type === 'room_joined');
    cBlue.send({ type: 'create_room', team: 'blue', champion: 'ahri', playerName: 'BlueAhri' });
    const blueJoin = await blueJoinP;
    if (blueJoin.msg.type !== 'room_joined') throw new Error('expected room_joined');
    const { roomCode, reconnectToken: blueToken } = blueJoin.msg;

    const redJoinP = cRed.waitNext((m) => m.type === 'room_joined');
    cRed.send({ type: 'join_room', roomCode, team: 'red', champion: 'garen', playerName: 'RedGaren' });
    const redJoin = await redJoinP;
    if (redJoin.msg.type !== 'room_joined') throw new Error('expected room_joined');

    const startBP = cBlue.waitNext((m) => m.type === 'match_started');
    const startRP = cRed.waitNext((m) => m.type === 'match_started');
    cBlue.send({ type: 'start_match' });
    await Promise.all([startBP, startRP]);

    const match = server.roomManager.rooms.get(roomCode)!.match!;
    const redGaren = match.sim.getChampionBySlot(redJoin.msg.slot);
    // Hide Red Garen inside a bush far from Blue vision
    const bush = RIFT_BUSHES[1]!;
    redGaren.x = (bush.rect.x1 + bush.rect.x2) / 2;
    redGaren.y = (bush.rect.y1 + bush.rect.y2) / 2;
    redGaren.revealTicksLeft = 0;

    // Move all Blue bots away from that bush just in case
    for (const c of match.sim.champions) {
      if (c.team === 'blue') { c.x = 500; c.y = 7500; }
    }

    const isTick2 = (m: typeof blueJoin.msg) =>
      (m.type === 'snapshot' && m.snapshot.tick === 2) ||
      (m.type === 'snapshot_delta' && m.delta.tick === 2);
    const bSnapP = cBlue.waitNext(isTick2);
    match.sim.queueCommand({ slot: blueJoin.msg.slot, seq: 1, intent: 'ping', pingKind: 'danger', x: 600, y: 7200 });
    const redSnapP = cRed.waitNext(isTick2);
    match.stepOnce();
    match.stepOnce();
    const bSnap = await bSnapP;
    expect(bSnap.raw).not.toContain(`"id":${redGaren.id}`);
    const redSnap = await redSnapP;
    const bEvents = bSnap.msg.type === 'snapshot' ? bSnap.msg.snapshot.events : bSnap.msg.type === 'snapshot_delta' ? (bSnap.msg.delta.events ?? []) : [];
    const rEvents = redSnap.msg.type === 'snapshot' ? redSnap.msg.snapshot.events : redSnap.msg.type === 'snapshot_delta' ? (redSnap.msg.delta.events ?? []) : [];
    expect(bEvents.filter((e) => e.type === 'ping')).toHaveLength(1);
    expect(rEvents.filter((e) => e.type === 'ping')).toHaveLength(0);

    const blue = match.sim.getChampionBySlot(blueJoin.msg.slot);
    cBlue.send({ type: 'command', cmd: { seq: 41, intent: 'move', x: 2500, y: 5500 } });
    await cBlue.sync();
    match.stepOnce();
    expect(blue.order).toBe('move');

    // A queued order must not survive the disconnect or advance the input counter.
    cBlue.send({ type: 'command', cmd: { seq: 42, intent: 'recall' } });
    await cBlue.sync();
    const statusP = cRed.waitNext((m) => m.type === 'player_status');
    await cBlue.close();
    const st = await statusP;
    expect(st.msg.type === 'player_status' && !st.msg.connected).toBe(true);
    match.stepOnce();
    expect(blue.order).toBe('idle');
    expect(blue.recallEndTick).toBeNull();
    expect(match.sim.lastSeq[blue.slot]).toBe(41);

    const cBlue2 = new TestWS(url);
    await cBlue2.waitOpen();
    const reconP = cBlue2.waitNext((m) => m.type === 'snapshot' && Boolean(m.snapshot.resetInterpolation));
    cBlue2.send({ type: 'reconnect', roomCode, reconnectToken: blueToken });
    const recon = await reconP;
    expect(recon.msg.type === 'snapshot' && recon.msg.snapshot.resetInterpolation).toBe(true);
    expect(cBlue2.messages.map((m) => m.type)).toEqual(['match_started', 'snapshot']);
    cBlue2.send({ type: 'command', cmd: { seq: 43, intent: 'move', x: 2500, y: 5500 } });
    await cBlue2.sync();
    match.stepOnce();
    expect(blue.order).toBe('move');
    expect(match.sim.lastSeq[blue.slot]).toBe(43);

    // Destroy Red Nexus -> both agree on blue_win
    const redNexus = match.sim.structures.find((s) => s.team === 'red' && s.structureKind === 'nexus')!;
    redNexus.invulnerable = false;
    redNexus.hp = 0;
    redNexus.alive = false;

    const endBP = cBlue2.waitNext((m) => m.type === 'snapshot' && m.snapshot.matchResult !== 'ongoing');
    const endRP = cRed.waitNext((m) => m.type === 'snapshot' && m.snapshot.matchResult !== 'ongoing');
    match.stepOnce();
    const [endB, endR] = await Promise.all([endBP, endRP]);
    expect(endB.msg.type === 'snapshot' && endB.msg.snapshot.matchResult).toBe('blue_win');
    expect(endR.msg.type === 'snapshot' && endR.msg.snapshot.matchResult).toBe('blue_win');

    await Promise.all([cBlue2.close(), cRed.close()]);
  });

  it('hands control to a working bot at the grace deadline and rejects late reconnects', async () => {
    server = createServer({ tickMs: 0 });
    const url = `ws://127.0.0.1:${await server.listen(0)}/ws`;
    const player = new TestWS(url);
    await player.waitOpen();
    const joining = player.waitNext((m) => m.type === 'room_joined');
    player.send({ type: 'create_room', team: 'blue', champion: 'ahri' });
    const { msg } = await joining;
    if (msg.type !== 'room_joined') throw new Error('expected room_joined');
    const { roomCode, reconnectToken, slot } = msg;
    const start = player.waitNext((m) => m.type === 'snapshot');
    player.send({ type: 'start_match' });
    await start;
    const room = server.roomManager.rooms.get(roomCode)!;
    const match = room.match!;
    const hero = match.sim.getChampionBySlot(slot);
    player.send({ type: 'command', cmd: { seq: 500, intent: 'stop' } });
    await player.sync();
    match.stepOnce();
    const closed = new Promise<void>((resolve) => room.slots[slot]!.socket!.once('close', () => resolve()));
    await player.close();
    await closed;
    for (let i = 1; i < RECONNECT_GRACE_TICKS; i++) match.stepOnce();
    expect(hero.isBot).toBe(false);
    match.stepOnce();
    expect(hero.isBot).toBe(true);
    const startPos = [hero.x, hero.y];
    for (let i = 0; i < 12; i++) match.stepOnce();
    expect([hero.x, hero.y]).not.toEqual(startPos);

    const late = new TestWS(url);
    await late.waitOpen();
    const rejected = late.waitNext(() => true);
    late.send({ type: 'reconnect', roomCode, reconnectToken });
    expect((await rejected).msg.type).toBe('error');
    expect(room.slots[slot]).toMatchObject({ connected: false, socket: null });
    await late.close();
  });

  it('restores a lobby seat until a new player claims it, then retires the old token', async () => {
    server = createServer({ tickMs: 0 });
    const url = `ws://127.0.0.1:${await server.listen(0)}/ws`;
    async function join(request: unknown) {
      const client = new TestWS(url);
      await client.waitOpen();
      const reply = client.waitNext(() => true);
      client.send(request);
      const { msg } = await reply;
      if (msg.type !== 'room_joined') throw new Error('expected room_joined');
      return { client, msg };
    }
    const seat = { team: 'blue', champion: 'ahri' };
    const first = await join({ type: 'create_room', ...seat, playerName: 'First' });
    const { roomCode, slot, reconnectToken } = first.msg;
    const room = server.roomManager.rooms.get(roomCode)!;
    const reconnect = { type: 'reconnect', roomCode, reconnectToken };
    async function leave(client: TestWS) {
      const closed = new Promise<void>((resolve) => room.slots[slot]!.socket!.once('close', () => resolve()));
      await client.close();
      await closed;
    }
    await leave(first.client);
    const resumed = await join(reconnect);
    expect(resumed.msg.room.slots[slot]).toMatchObject({ playerName: 'First', isBot: false, connected: true });
    await leave(resumed.client);
    const next = await join({ type: 'join_room', roomCode, ...seat, playerName: 'Second' });
    expect(next.msg.slot).toBe(slot);
    expect(next.msg.reconnectToken).not.toBe(reconnectToken);
    await leave(next.client);
    const stale = new TestWS(url);
    await stale.waitOpen();
    const reply = stale.waitNext(() => true);
    stale.send(reconnect);
    expect((await reply).msg.type).toBe('error');
    expect(room.slots[slot]!.connected).toBe(false);
    await stale.close();
  });

  it('updates team, champion, and custom D/F summoner spells live in the lobby via update_slot', async () => {
    server = createServer({ tickMs: 0 });
    const url = `ws://127.0.0.1:${await server.listen(0)}/ws`;

    const c = new TestWS(url);
    await c.waitOpen();
    const joinP = c.waitNext((m) => m.type === 'room_joined');
    c.send({ type: 'create_room', team: 'blue', champion: 'ahri', playerName: 'Tester', spellD: 'flash', spellF: 'heal' });
    const joined = await joinP;
    if (joined.msg.type !== 'room_joined') throw new Error('expected room_joined');
    const { roomCode } = joined.msg;
    expect(joined.msg.room.slots[joined.msg.slot]).toMatchObject({
      team: 'blue',
      champion: 'ahri',
      spellD: 'flash',
      spellF: 'heal'
    });

    const movedP = c.waitNext((m) => m.type === 'room_joined' && m.team === 'red');
    c.send({ type: 'update_slot', team: 'red', champion: 'ezreal', spellD: 'ghost', spellF: 'exhaust' });
    const moved = await movedP;
    if (moved.msg.type !== 'room_joined') throw new Error('expected room_joined');
    expect(moved.msg.room.slots[moved.msg.slot]).toMatchObject({
      team: 'red',
      champion: 'ezreal',
      spellD: 'ghost',
      spellF: 'exhaust'
    });
    // Old blue seat returned to bot
    expect(moved.msg.room.slots[joined.msg.slot]!.isBot).toBe(true);

    const startP = c.waitNext((m) => m.type === 'match_started');
    c.send({ type: 'start_match' });
    await startP;

    const match = server.roomManager.rooms.get(roomCode)!.match!;
    const hero = match.sim.getChampionBySlot(moved.msg.slot);
    expect(hero.team).toBe('red');
    expect(hero.champion).toBe('ezreal');
    expect(hero.spellD).toBe('ghost');
    expect(hero.spellF).toBe('exhaust');
    await c.close();
  });

  it('supports snapshot_delta compression, team/all chat isolation, net_ping/pong, ready, difficulty, and duplicate-champ guard', async () => {
    server = createServer({ tickMs: 0 });
    const port = await server.listen(0, '127.0.0.1');
    const url = `ws://127.0.0.1:${port}/ws`;

    const b1 = new TestWS(url);
    const b2 = new TestWS(url);
    const r1 = new TestWS(url);
    await Promise.all([b1.waitOpen(), b2.waitOpen(), r1.waitOpen()]);

    const j1P = b1.waitNext((m) => m.type === 'room_joined');
    b1.send({ type: 'create_room', team: 'blue', champion: 'yasuo', playerName: 'Blue1', botDifficulty: 'easy' });
    const j1 = await j1P;
    if (j1.msg.type !== 'room_joined') throw new Error('expected room_joined');
    const { roomCode } = j1.msg;
    expect(j1.msg.room.botDifficulty).toBe('easy');

    // Join second blue player & red player
    const j2P = b2.waitNext((m) => m.type === 'room_joined');
    b2.send({ type: 'join_room', roomCode, team: 'blue', champion: 'jinx', playerName: 'Blue2' });
    await j2P;

    const jrP = r1.waitNext((m) => m.type === 'room_joined');
    r1.send({ type: 'join_room', roomCode, team: 'red', champion: 'darius', playerName: 'Red1' });
    await jrP;

    // Duplicate human champion on same team rejected
    const dupErrP = b2.waitNext((m) => m.type === 'error');
    b2.send({ type: 'update_slot', champion: 'yasuo' });
    const dupErr = await dupErrP;
    expect(dupErr.msg.type === 'error' && dupErr.msg.message).toMatch(/already taken/i);

    // Ready & Difficulty updates broadcast to lobby
    const readyP = r1.waitNext((m) => m.type === 'room_state' && Boolean(m.room.slots[j1.msg.slot]?.ready));
    b1.send({ type: 'set_ready', ready: true });
    await readyP;

    const diffP = b2.waitNext((m) => m.type === 'room_state' && m.room.botDifficulty === 'hard');
    b1.send({ type: 'set_difficulty', botDifficulty: 'hard' });
    await diffP;

    // RTT net_ping -> net_pong
    const pongP = b1.waitNext((m) => m.type === 'net_pong');
    b1.send({ type: 'net_ping', clientTime: 12345.5 });
    const pong = await pongP;
    expect(pong.msg.type === 'net_pong' && pong.msg.clientTime).toBe(12345.5);

    // Chat: team-only stays on blue team, /all reaches red team
    const b2TeamChatP = b2.waitNext((m) => m.type === 'chat' && m.text === 'blue secret');
    b1.send({ type: 'chat', text: 'blue secret', all: false });
    await b2TeamChatP;
    const r1SyncP = r1.waitNext((m) => m.type === 'net_pong' && m.clientTime === 999);
    r1.send({ type: 'net_ping', clientTime: 999 });
    await r1SyncP;
    expect(r1.messages.some((m) => m.type === 'chat' && m.text === 'blue secret')).toBe(false);

    const r1AllChatP = r1.waitNext((m) => m.type === 'chat' && m.text === 'gg wp');
    b1.send({ type: 'chat', text: 'gg wp', all: true });
    const allChat = await r1AllChatP;
    expect(allChat.msg.type === 'chat' && allChat.msg.all).toBe(true);

    // Start match -> tick 0 full snapshot, tick 2 snapshot_delta omitting unchanged static lists
    const startP = b1.waitNext((m) => m.type === 'match_started');
    b1.send({ type: 'start_match' });
    await startP;

    const match = server.roomManager.rooms.get(roomCode)!.match!;
    const d2P = b1.waitNext((m) => m.type === 'snapshot_delta' && m.delta.tick === 2);
    match.stepOnce();
    match.stepOnce();
    const d2 = await d2P;
    expect(d2.msg.type).toBe('snapshot_delta');
    if (d2.msg.type === 'snapshot_delta') {
      expect(d2.msg.delta.structures).toBeUndefined();
      expect(d2.msg.delta.monsters).toBeUndefined();
    }

    // Advance to 30th broadcast (tick 60) -> periodic full snapshot keyframe
    const kfP = b1.waitNext((m) => m.type === 'snapshot' && m.snapshot.tick === 60);
    for (let t = 2; t < 60; t++) match.stepOnce();
    const kf = await kfP;
    expect(kf.msg.type).toBe('snapshot');

    await Promise.all([b1.close(), b2.close(), r1.close()]);
  });
});
