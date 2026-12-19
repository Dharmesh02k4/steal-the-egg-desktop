import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer } from '../server/index.js';
import { ROOM_VERSION } from '../src/engine/createRoom.js';

const open = (url) => new Promise((done, fail) => {
  const ws = new WebSocket(url), inbox = [];
  let waiting = null;
  ws.on('message', (raw) => { const m = JSON.parse(raw.toString()); inbox.push(m); waiting?.(); });
  ws.on('open', () => done({
    ws, inbox, say: (m) => ws.send(JSON.stringify(m)),
    next: async (kind, check = () => true) => {
      for (;;) {
        const i = inbox.findIndex((m) => m.k === kind && check(m));
        if (i >= 0) return inbox.splice(i, 1)[0];
        await new Promise((r, bad) => { const t = setTimeout(() => bad(new Error('no ' + kind)), 4000); waiting = () => { clearTimeout(t); r(); }; });
      }
    },
  }));
  ws.on('error', fail);
});

test('the dedicated server seats two players in one room, starts a match and streams state to both', async () => {
  const app = startServer({ port: 0, host: '127.0.0.1', log: () => {} }), port = await app.ready;
  try {
    const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    assert.deepEqual([health.ok, health.rooms], [true, 0]);
    await assert.rejects(open(`ws://127.0.0.1:${port}/rooms/bad`), 'room codes are validated before the upgrade');

    const hostSide = await open(`ws://127.0.0.1:${port}/rooms/SRVTST`);
    hostSide.say({ k: 'hello', v: ROOM_VERSION, code: 'SRVTST', create: true, name: 'Host', teamSize: 1, debug: true, solo: true });
    const welcome = await hostSide.next('welcome');
    assert.equal(welcome.seat, 0);
    const guest = await open(`ws://127.0.0.1:${port}/rooms/SRVTST`);
    guest.say({ k: 'hello', v: ROOM_VERSION, code: 'SRVTST', name: 'Guest' });
    assert.equal((await guest.next('welcome')).seat, 1);
    await hostSide.next('lobby', (m) => m.people.filter(Boolean).length === 2);
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).players, 2);

    // Server rooms are never the local-only debug kind, even when a client asks.
    hostSide.say({ k: 'dbg', op: 'phase', ph: 4 });
    guest.say({ k: 'ready', on: true });
    await hostSide.next('lobby', (m) => m.people[1]?.ready);
    hostSide.say({ k: 'start' });
    const [a, b] = await Promise.all([hostSide.next('state'), guest.next('state')]);
    assert.equal(a.epoch, b.epoch);
    assert.equal(a.frames.length, 2);
    assert.notEqual(a.seat, b.seat);
    assert.ok(a.m.ph < 4, 'the debug phase jump was ignored');

    guest.ws.close();
    await hostSide.next('state', (m) => m.lost);
  } finally { await app.stop(); }
});
