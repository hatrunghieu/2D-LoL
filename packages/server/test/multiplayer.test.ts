import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { RIFT_BUSHES, type S2CMessage } from '@glasswake/shared';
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

    const bSnapP = cBlue.waitNext((m) => m.type === 'snapshot');
    match.stepOnce();
    match.stepOnce();
    const bSnap = await bSnapP;
    expect(bSnap.raw).not.toContain(`"id":${redGaren.id}`);

    // Disconnect Blue & reconnect with token
    const statusP = cRed.waitNext((m) => m.type === 'player_status');
    await cBlue.close();
    const st = await statusP;
    expect(st.msg.type === 'player_status' && !st.msg.connected).toBe(true);

    const cBlue2 = new TestWS(url);
    await cBlue2.waitOpen();
    const reconP = cBlue2.waitNext((m) => m.type === 'snapshot' && Boolean(m.snapshot.resetInterpolation));
    cBlue2.send({ type: 'reconnect', roomCode, reconnectToken: blueToken });
    const recon = await reconP;
    expect(recon.msg.type === 'snapshot' && recon.msg.snapshot.resetInterpolation).toBe(true);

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
});
