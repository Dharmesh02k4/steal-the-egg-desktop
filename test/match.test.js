import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, ROOM_VERSION } from '../src/engine/createRoom.js';
import { createMatch, stepMatch, applyFx, world } from '../src/shared/match.js';
import { PHASE, FX, ROLE, EGG, LIFE } from '../src/shared/protocol.js';
import { CONFIG } from '../src/shared/game.config.ts';

const seats = Array.from({ length: 8 }, (_, i) => ({ seat: i, name: 'P' + i, team: i < 4 ? 'A' : 'B', bot: true, look: {} }));

test('status effects never stack and immunity follows Stuck', () => {
  const M = createMatch({ seats, seed: 3 });
  const p = M.players[5];
  assert.equal(applyFx(M, p, FX.STUCK, 10, null), true);
  assert.equal(applyFx(M, p, FX.STUCK, 10, null), false, 'no stacking');
  p.fx[FX.STUCK] = 0.01; stepMatch(M, []);
  assert.ok(p.imm[FX.STUCK] > 4.9, 'glue immunity after Stuck');
  assert.equal(applyFx(M, p, FX.STUCK, 10, null), false, 'immune');
});

test('roles: team A steals first; protectors become Hunters at the Eruption', () => {
  const M = createMatch({ seats, seed: 4 });
  assert.equal(M.players[0].role, ROLE.STEALER);
  assert.equal(M.players[4].role, ROLE.PROTECTOR);
  // Put an egg in a vault and skip to the end of the heist.
  M.phase = PHASE.HEIST; M.t = M.heistLen; M.eggs[0].state = EGG.VAULT; M.eggs[0].vault = 0;
  stepMatch(M, []);
  assert.equal(M.phase, PHASE.ERUPTION);
  assert.equal(M.players[4].role, ROLE.HUNTER);
  assert.equal(M.players[0].egg, 0, 'a stealer leaves holding the stolen egg');
  assert.equal(M.zones.length, CONFIG.zones.schedule.length);
});

test('a full bot match runs: 2 rounds, side swap, scoring, final result', () => {
  let T = 1e6; const out = [];
  const room = createRoom('TESTAA', (to, m) => out.push(m), () => {}, () => T, { localOnly: true });
  room.input('self', { k: 'hello', v: ROOM_VERSION, code: 'TESTAA', create: true, name: 'Host', solo: true });
  room.input('self', { k: 'start' });
  const phases = new Set(), stealers = new Set();
  let final = null;
  for (let i = 0; i < 60 * 60 * 16 && !final; i++) {
    T += 1000 / 60; room.update();
    for (const m of out.splice(0)) {
      if (m.k === 'state') { phases.add(m.m.ph); stealers.add(m.m.st); }
      if (m.k === 'lobby' && m.final) final = m.final;
    }
  }
  assert.ok(final, 'match finished');
  assert.ok(phases.has(PHASE.HEIST) && phases.has(PHASE.END));
  assert.deepEqual([...stealers].sort(), [0, 1], 'both teams stole (side swap)');
  assert.equal(final.score.A + final.score.B >= 0, true);
  assert.ok(final.rounds.length >= 2);
  void LIFE; void world;
});
