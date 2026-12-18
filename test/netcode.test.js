// Prediction + reconciliation against the real room authority at 150 ms round trip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, ROOM_VERSION } from '../src/engine/createRoom.js';
import { stepMovement, unpackMover, copyMover, quantizeMover, MOVER_KEYS } from '../src/shared/movement.js';
import { modsFor, world } from '../src/shared/match.js';
import { quantize, packCmd, emptyCmd, BTN, PHASE } from '../src/shared/protocol.js';
import { DT } from '../src/shared/game.config.ts';

function harness(latencyMs, arenaId) {
  let T = 1e6;
  let nextPing = T + 1600;
  const now = () => T, inbox = [], toServer = [];
  const room = createRoom('NETTST', (to, m) => inbox.push({ at: T + latencyMs / 2, m: structuredClone(m) }), () => {}, now);
  room.input('self', { k: 'hello', v: ROOM_VERSION, code: 'NETTST', arenaId, create: true, name: 'Tester', solo: true });
  room.input('self', { k: 'start' });
  const C = { mv: null, pending: [], seq: 0, epoch: 0, me: 0, maxErr: 0, errs: [], phase: 0, life: 0, role: 0, fx: new Float64Array(7), egg: -1 };
  function deliver() {
    while (toServer.length && toServer[0].at <= T) room.input('self', toServer.shift().m);
    while (inbox.length && inbox[0].at <= T) {
      const { m } = inbox.shift();
      if (m.k !== 'state' || !m.me) continue;
      C.epoch = m.epoch; C.phase = m.m.ph; C.me = m.seat;
      const f = m.frames[C.me]; const prevLife = C.life; C.life = f[10]; C.role = f[11]; C.egg = f[17]; C.steady = prevLife === 0 && C.life === 0;
      const server = unpackMover(m.me.slice(0, MOVER_KEYS.length));
      C.pending = C.pending.filter((c) => c.seq > m.ack);
      const replay = copyMover(server);
      const mods = modsFor({ fx: C.fx, life: C.life, role: C.role, egg: C.egg }, C.phase, 99, false);
      for (const c of C.pending) { stepMovement(replay, c, mods, world(arenaId)); quantizeMover(replay); }
      if (C.mv && C.phase === PHASE.HEIST && C.steady) { const e = Math.hypot(C.mv.x - replay.x, C.mv.y - replay.y, C.mv.z - replay.z); C.errs.push(e); C.maxErr = Math.max(C.maxErr, e); }
      C.mv = replay;
    }
  }
  return {
    room, C,
    tick(cmdFn) {
      T += 1000 / 60;
      // The real transport sends heartbeats even during the 8 s vault pick.
      if (T >= nextPing) {
        toServer.push({ at: T + latencyMs / 2, m: { k: 'ping', t: T } });
        nextPing += 1600;
      }
      room.update();
      deliver();
      if (!C.mv || C.phase !== PHASE.HEIST) return;
      const cmd = quantize(cmdFn(emptyCmd()));
      cmd.seq = ++C.seq;
      const mods = modsFor({ fx: C.fx, life: C.life, role: C.role, egg: C.egg }, C.phase, 99, false);
      stepMovement(C.mv, cmd, mods, world(arenaId)); quantizeMover(C.mv);
      C.pending.push(cmd);
      if (C.seq % 2 === 0) toServer.push({ at: T + latencyMs / 2, m: { k: 'move', epoch: C.epoch, seq: C.seq, c: C.pending.slice(-2).map(packCmd), r: latencyMs } });
    },
  };
}

for (const arenaId of ['caldera', 'jungle']) test('prediction stays within a few cm at 150 ms RTT in ' + arenaId, () => {
  const H = harness(150, arenaId);
  let t = 0;
  // Sprint, jump, dash and strafe from the vault toward the Nest during the Heist.
  const plan = (c) => {
    t++;
    c.yaw = Math.PI; c.my = 1; c.b = BTN.SPRINT;
    if (t % 90 < 8) c.b |= BTN.JUMP;
    if (t % 200 === 50) c.b |= BTN.DASH;
    return c;
  };
  for (let i = 0; i < 60 * 25; i++) H.tick(plan);
  assert.ok(H.C.errs.length > 100, 'received reconciled snapshots');
  const avg = H.C.errs.reduce((a, b) => a + b, 0) / H.C.errs.length;
  assert.ok(avg < 0.05, 'average correction ' + avg.toFixed(4) + ' m');
  assert.ok(H.C.maxErr < 0.05, 'max correction ' + H.C.maxErr.toFixed(3) + ' m');
});

test('a stalled Quick Play renderer keeps its seat, network rooms still time out', () => {
  for (const localOnly of [false, true]) {
    let time = 1e6;
    const messages = [], dropped = [];
    const room = createRoom('STALLX', (_, m) => messages.push(m), (id) => dropped.push(id), () => time, { localOnly });
    room.input('self', { k: 'hello', v: ROOM_VERSION, code: 'STALLX', create: true, name: 'Player', solo: true });
    room.input('self', { k: 'start' });
    time += 10000;
    room.update();
    assert.deepEqual(dropped, localOnly ? [] : ['self']);
    if (localOnly) {
      room.input('self', { k: 'ping', t: time });
      assert.equal(messages.at(-1).k, 'pong');
    }
  }
});
