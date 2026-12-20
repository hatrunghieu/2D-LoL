import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { MIST_PATCH, type S2CMessage } from '@glasswake/shared';
import { createServer, type GlasswakeServer } from '../src/index.js';

class TestClient {
  public ws: WebSocket;
  public rawMessages: string[] = [];
  public messages: S2CMessage[] = [];
  private waiters: Array<(msg: S2CMessage, raw: string) => boolean> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      const raw = String(data);
      const msg = JSON.parse(raw) as S2CMessage;
      this.rawMessages.push(raw);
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

  public waitFor<T extends S2CMessage>(
    pred: (msg: S2CMessage) => msg is T,
    timeoutMs = 5000
  ): Promise<{ msg: T; raw: string }> {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i]!;
      if (pred(m)) {
        return Promise.resolve({ msg: m, raw: this.rawMessages[i]! });
      }
    }
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('Timed out waiting for WS message')), timeoutMs);
      this.waiters.push((m, raw) => {
        if (pred(m)) {
          clearTimeout(timer);
          res({ msg: m, raw });
          return true;
        }
        return false;
      });
    });
  }

  public waitNext(pred: (msg: S2CMessage) => boolean, timeoutMs = 5000): Promise<{ msg: S2CMessage; raw: string }> {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('Timed out waiting for next WS message')), timeoutMs);
      this.waiters.push((m, raw) => {
        if (pred(m)) {
          clearTimeout(timer);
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

describe('Two-client authoritative multiplayer & concealment', () => {
  let server: GlasswakeServer | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('filters concealed enemy on the wire, handles disconnect/reconnect token, and agrees on match end', async () => {
    // Use tickMs=0 so we drive ticks deterministically inside the test without timers racing
    server = createServer({ tickMs: 0 });
    const port = await server.listen(0, '127.0.0.1');
    const url = `ws://127.0.0.1:${port}/ws`;

    const cWest = new TestClient(url);
    const cEast = new TestClient(url);
    await Promise.all([cWest.waitOpen(), cEast.waitOpen()]);

    // West creates room, East joins, West starts
    cWest.send({ type: 'create_room', hero: 'brin', team: 'west', playerName: 'W', seed: 99 });
    const wJoin = await cWest.waitFor((m): m is Extract<S2CMessage, { type: 'room_joined' }> => m.type === 'room_joined');
    const roomCode = wJoin.msg.roomCode;
    const westToken = wJoin.msg.reconnectToken;

    cEast.send({ type: 'join_room', roomCode, playerName: 'E' });
    await cEast.waitFor((m): m is Extract<S2CMessage, { type: 'room_joined' }> => m.type === 'room_joined');

    cWest.send({ type: 'start_match' });
    await Promise.all([
      cWest.waitFor((m): m is Extract<S2CMessage, { type: 'match_started' }> => m.type === 'match_started'),
      cEast.waitFor((m): m is Extract<S2CMessage, { type: 'match_started' }> => m.type === 'match_started')
    ]);

    const room = server.roomManager.rooms.get(roomCode)!;
    const match = room.match!;

    // Place East hero inside concealed sea-mist patch (clear of West hero)
    const eastHero = match.sim.getHeroBySlot(1);
    const mistX = (MIST_PATCH.x1 + MIST_PATCH.x2) / 2;
    const mistY = (MIST_PATCH.y1 + MIST_PATCH.y2) / 2;
    eastHero.x = mistX;
    eastHero.y = mistY;
    eastHero.revealTicksLeft = 0;

    // Advance 2 ticks to trigger a 15 Hz broadcast
    const wSnapPromise = cWest.waitNext((m) => m.type === 'snapshot');
    match.stepOnce();
    match.stepOnce();
    const wSnap = await wSnapPromise;

    // Inspect raw wire payload: West MUST NOT receive East hero ID, slot 1 hero, or mist coordinates
    expect(wSnap.raw).not.toContain(`"id":${eastHero.id}`);
    expect(wSnap.raw).not.toContain(`"slot":1`);
    expect(wSnap.raw).not.toContain(String(mistX));
    expect(wSnap.msg.type).toBe('snapshot');
    if (wSnap.msg.type === 'snapshot') {
      expect(wSnap.msg.snapshot.heroes.find((h) => h.team === 'east')).toBeUndefined();
    }

    // Disconnect West, verify slot stops & is reserved (opponent_status broadcast to East)
    const oppStatusPromise = cEast.waitNext((m) => m.type === 'opponent_status');
    await cWest.close();
    const oppStatus = await oppStatusPromise;
    expect(oppStatus.msg.type).toBe('opponent_status');
    if (oppStatus.msg.type === 'opponent_status') {
      expect(oppStatus.msg.connected).toBe(false);
      expect(oppStatus.msg.botTakeover).toBe(false);
    }

    // Reconnect West using private reconnectToken within 20s grace window
    const cWest2 = new TestClient(url);
    await cWest2.waitOpen();
    cWest2.send({ type: 'reconnect', roomCode, reconnectToken: westToken });
    const reconnectedSnap = await cWest2.waitFor(
      (m): m is Extract<S2CMessage, { type: 'snapshot' }> =>
        m.type === 'snapshot' && Boolean(m.snapshot.resetInterpolation)
    );
    expect(reconnectedSnap.msg.snapshot.resetInterpolation).toBe(true);
    // East hero is STILL concealed in the fresh reconnect snapshot!
    expect(reconnectedSnap.raw).not.toContain(`"id":${eastHero.id}`);
    expect(reconnectedSnap.raw).not.toContain(String(mistX));

    // Destroy East tower & engine -> verify both clients agree on match result
    const eastTower = match.sim.getStructure('east', 'tower');
    const eastEngine = match.sim.getStructure('east', 'engine');
    eastTower.hp = 0;
    eastTower.alive = false;
    eastEngine.locked = false;
    eastEngine.hp = 0;
    eastEngine.alive = false;

    const wEndP = cWest2.waitNext((m) => m.type === 'snapshot' && m.snapshot.matchResult !== 'ongoing');
    const eEndP = cEast.waitNext((m) => m.type === 'snapshot' && m.snapshot.matchResult !== 'ongoing');
    match.stepOnce();

    const [wEnd, eEnd] = await Promise.all([wEndP, eEndP]);
    expect(wEnd.msg.type === 'snapshot' && wEnd.msg.snapshot.matchResult).toBe('west_win');
    expect(eEnd.msg.type === 'snapshot' && eEnd.msg.snapshot.matchResult).toBe('west_win');

    await Promise.all([cWest2.close(), cEast.close()]);
  });
});
