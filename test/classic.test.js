import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, ROOM_VERSION } from '../src/engine/createRoom.js';

test('Classic keeps ticking after a push and a bot Crow changing lanes', () => {
  let now = 100, seq = 0, frame;
  const events = [];
  const room = createRoom('ABCDEF', (id, msg) => {
    if (id !== 'host' || msg.k !== 'state') return;
    frame = msg;
    events.push(...msg.events);
  }, () => {}, () => now);
  for (const name of ['host', 'guest']) {
    room.input(name, { k: 'hello', code: 'ABCDEF', v: ROOM_VERSION, name, create: name === 'host' });
  }
  room.input('host', { k: 'settings', first: -2, rounds: 1 });
  room.input('guest', { k: 'ready', on: true });
  room.input('host', { k: 'start' });
  now += 3200;
  room.update();
  const guard = frame.order[0];
  assert.equal(frame.frames[guard][19], 0);
  function run(n, host, guest = {}) {
    for (let i = 0; i < n; i++) {
      const move = { k: 'move', epoch: frame.epoch, seq: ++seq, dx: 0, dz: 0 };
      room.input('host', { ...move, ...host });
      room.input('guest', { ...move, ...guest });
      now += 50;
      room.update();
    }
  }

  // Run along the back wall, push the other runner, then lure the bot across the junction.
  run(25, { dx: 4.2 });
  run(1, { push: true });
  run(8, {});
  assert.ok(events.some(([kind, seat]) => kind === 'bump' && seat === 1));
  const start = frame.tick;
  run(1, {}, { ping: true });
  run(30, {});
  assert.equal(frame.phase, 'play');
  assert.equal(frame.frames[guard][19], 1);
  assert.ok(frame.frames[guard][0] > 0);
  assert.ok(frame.tick >= start + 90);
  assert.equal(frame.frames[1][24], 0);
});
