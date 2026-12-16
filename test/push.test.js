import test from 'node:test';
import assert from 'node:assert/strict';
import { COOLDOWN, PUSH_RADIUS, WINDUP, resetPush, stepPush } from '../src/engine/push.js';
import { createRoom, ROOM_VERSION } from '../src/engine/createRoom.js';

function runner(index, x, more = {}) {
  const p = { index, x, y: 0, z: 0, vx: 0, vz: 0, angle: 0, egg: -1, person: true, ...more };
  resetPush(p);
  return p;
}

function play(runners) {
  const events = [];
  let tick = 0;
  return {
    events,
    run(count, request = -1) {
      for (let i = 0; i < count; i++) {
        const inputs = runners.map(p => ({ push: p.index === request }));
        stepPush(runners, inputs, ++tick, (kind, p) => events.push([kind, p.index]));
      }
    }
  };
}

test('one charge, radial range, jump dodge and cooldown', () => {
  const a = runner(0, 0), b = runner(1, -PUSH_RADIUS);
  const far = runner(2, PUSH_RADIUS + .01), jumper = runner(3, 1, { y: .5 });
  const game = play([a, b, far, jumper]);
  game.run(WINDUP, 0);
  assert.equal(b.vx, 0);
  game.run(1);
  assert.ok(b.vx < 0);
  assert.equal(jumper.vx, 0);
  assert.equal(far.vx, 0);
  game.run(COOLDOWN - WINDUP - 1, 0);
  assert.deepEqual(game.events, [['charge', 0], ['push', 0], ['bump', 1]]);
  game.run(1, 0);
  assert.equal(a.charge, WINDUP);
});

test('boost keeps the egg and shield blocks a second pulse', () => {
  const carrier = runner(1, 1, { egg: 2, home: { x: 3, z: 0 } });
  const game = play([runner(0, 0), carrier, runner(2, 2)]);
  game.run(1, 0);
  game.run(1, 2);
  game.run(WINDUP);
  assert.ok(carrier.vx > 0);
  assert.equal(carrier.egg, 2);
  assert.deepEqual(game.events.filter(([, id]) => id === 1), [['boost', 1]]);
});

test('bots can push, overlapping runners separate and resets clear timers', () => {
  const bot = runner(0, 0, { person: false }), player = runner(1, 0);
  const game = play([bot, player]);
  game.run(36 + WINDUP);
  assert.ok(player.vz > 0 && Number.isFinite(player.vx));
  assert.ok(player.shield && bot.pushCD);
  resetPush(player);
  resetPush(bot);
  assert.equal(player.shield + bot.pushCD + bot.charge, 0);
});

test('room accepts a runner push once, ignores Crow input and sends the new state', () => {
  let now = 100;
  const frames = [];
  const room = createRoom('ABCDEF', (id, msg) => {
    if (id === 'host' && msg.k === 'state') frames.push(msg);
  }, () => {}, () => now);
  for (const name of ['host', 'guest']) {
    room.input(name, { k: 'hello', code: 'ABCDEF', v: ROOM_VERSION, name, create: name === 'host' });
  }
  room.input('host', { k: 'settings', first: 0 });
  room.input('guest', { k: 'ready', on: true });
  room.input('host', { k: 'start' });
  now += 3200;
  room.update();
  const epoch = frames.at(-1).epoch;
  for (const name of ['host', 'guest']) {
    room.input(name, { k: 'move', dx: 0, dz: 0, epoch, seq: 1, push: true });
    room.input(name, { k: 'move', dx: 0, dz: 0, epoch, seq: 2, push: false });
  }
  for (let i = 0; i < 10; i++) {
    now += 50;
    room.update();
  }
  const latest = frames.at(-1).frames;
  assert.ok(latest.every(row => row.length === 25 && row.every(Number.isFinite)));
  assert.equal(latest[0][22], 0);
  assert.ok(latest[1][22] > 0);
  assert.deepEqual(frames.flatMap(m => m.events).filter(([k]) => k === 'push'), [['push', 1]]);
});
