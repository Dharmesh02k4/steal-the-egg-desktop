import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENAS, SIZES } from '../src/shared/arenas.js';
import { arena } from '../src/shared/arena.js';
import { groundHeight } from '../src/shared/collision.js';
import { createMatch, stepMatch, world } from '../src/shared/match.js';
import { EGG, PHASE } from '../src/shared/protocol.js';
import { createRoom, ROOM_VERSION } from '../src/engine/createRoom.js';

function host(options) {
  const messages = [];
  const room = createRoom('ROOMAA', (id, m) => messages.push({ id, ...m }), () => {});
  function join(name, create = false) {
    room.input(name, { k: 'hello', code: 'ROOMAA', v: ROOM_VERSION, name, create, ...(create && options) });
  }
  join('host', true);
  return { join, send: room.input, last: (k, id = 'host') => messages.findLast((m) => m.id === id && m.k === k) };
}

test('all arenas have connected routes, supported spawns and continuous causeways', () => {
  assert.equal(new Set(ARENAS.map((a) => a.id)).size, 13);
  const layouts = new Set();
  for (const spec of ARENAS) {
    const A = arena(spec.id), W = world(spec.id);
    assert.equal(A, W.arena);
    assert.equal(A.spec.id, spec.id);
    layouts.add(JSON.stringify(A.solids));
    const seen = new Set([A.altar.node]);
    for (const i of seen) for (const l of A.nav.nodes[i].links) seen.add(l.to);
    assert.equal(seen.size, A.nav.nodes.length);
    for (const p of [...A.protectorSpawns, ...A.vaults.flatMap((v) => v.spawns)]) {
      assert.equal(groundHeight(W, p.x, p.z, 20), p.y, spec.id);
    }
    for (const i of spec.paths) {
      const d = A.isles[i].dir;
      for (let k = 18; k < 41.5; k += .25) {
        assert.ok(Math.abs(groundHeight(W, d.x*k, d.z*k, 20) - 5) < .05);
      }
    }
  }
  assert.equal(layouts.size, 13);
});

test('1v1 through 4v4 retain the chosen arena, fill open slots, scale eggs and swap carriers', () => {
  for (const teamSize of SIZES) {
    const { last, send } = host({ teamSize, arenaId: 'mist' });
    send('host', { k: 'start' });
    const { lineup, arenaId } = last('lobby');
    assert.equal(arenaId, 'mist');
    assert.equal(lineup.filter((p) => p.bot).length, teamSize*2 - 1);
    assert.equal(last('state').frames.length, 2*teamSize);
    assert.equal(last('state').m.eg.length, teamSize);
    for (const stealerTeam of ['A', 'B']) {
      const seats = lineup.map((p, seat) => ({ ...p, seat }));
      const M = createMatch({ seats, arenaId, stealerTeam });
      assert.equal(M.layout, arena('mist'));
      M.phase = PHASE.HEIST;
      for (const e of M.eggs) { e.state = EGG.VAULT; e.vault = 0; }
      stepMatch(M, []);
      assert.equal(M.phase, PHASE.ERUPTION);
      assert.equal(new Set(M.eggs.map((e) => e.carrier)).size, teamSize);
      assert.ok(M.eggs.every((e) => M.players[e.carrier].team === stealerTeam));
    }
  }
});

test('only the host changes the arena or capacity, and shrinking cannot evict humans', () => {
  const { join, send, last } = host({ teamSize: 1, arenaId: 'jungle' });
  join('guest');
  join('extra');
  assert.match(last('reject', 'extra').why, /2 seats/);
  send('guest', { k: 'settings', teamSize: 3, arenaId: 'bloom' });
  send('guest', { k: 'ready', on: true });
  assert.equal(last('lobby').teamSize, 1);
  assert.equal(last('lobby').arenaId, 'jungle');
  send('host', { k: 'settings', teamSize: 2, arenaId: 'frost' });
  assert.equal(last('lobby', 'guest').arenaId, 'frost');
  assert.equal(last('lobby').people[1].ready, false);
  join('third');
  send('host', { k: 'settings', teamSize: 1 });
  send('host', { k: 'settings', teamSize: 7, arenaId: '__proto__' });
  assert.equal(last('lobby').teamSize, 2);
  for (const name of ['guest', 'third']) send(name, { k: 'ready', on: true });
  send('host', { k: 'start' });
  assert.equal(last('lobby').arenaId, 'frost');
  assert.equal(last('lobby').lineup.filter((p) => !p.bot).length, 3);
  assert.equal(last('state', 'guest').seat, 2);
  assert.equal(last('state', 'third').seat, 1);
});

test('a glancing toss rebounds across the rail normal and retains forward speed', () => {
  const M = createMatch({ seats: [{ team: 'A', seat: 0 }, { team: 'B', seat: 1 }] });
  M.phase = PHASE.HEIST;
  const egg = M.eggs[0];
  Object.assign(egg, { state: EGG.TOSSED, x: 1.61, z: -23, y: 5.43, vx: 10, vz: 4 });
  stepMatch(M, []);
  assert.ok(Math.abs(egg.vx + 3) < 1e-5);
  assert.ok(Math.abs(egg.vz - 4) < 1e-5);
  assert.ok(egg.x < 1.7);
});
