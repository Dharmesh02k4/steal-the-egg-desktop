import test from 'node:test';
import assert from 'node:assert/strict';
import { arena } from '../src/shared/arena.js';
import { buildWorld, groundHeight } from '../src/shared/collision.js';
import { newMover, stepMovement, defaultMods, jumpDistance } from '../src/shared/movement.js';
import { BTN } from '../src/shared/protocol.js';
import { CONFIG, JUMP_V, RISE_G } from '../src/shared/game.config.ts';

const W = buildWorld(arena()), mods = defaultMods();
const cmd = (o = {}) => ({ mx: 0, my: 0, yaw: Math.PI, pitch: 0, b: 0, ...o });
const run = (m, c, n) => { let last; for (let i = 0; i < n; i++) last = stepMovement(m, c, mods, W); return last; };

test('04 §2 derived jump numbers', () => {
  assert.ok(Math.abs(JUMP_V - 8) < 1e-9);
  assert.ok(Math.abs(RISE_G - 22.857) < 0.01);
  assert.ok(Math.abs(jumpDistance(7.5) - 4.7) < 0.05, 'sprint jump ≈ 4.7 m');
  assert.ok(Math.abs(jumpDistance(4.5) - 2.8) < 0.05, 'walk jump ≈ 2.8 m');
});

test('jump apex ≈ 1.4 m (plus apex hang), coyote and buffer windows', () => {
  const m = newMover(0, 5, -20); run(m, cmd(), 3);
  const y0 = m.y; let apex = 0;
  for (let i = 0; i < 90; i++) { const e = stepMovement(m, cmd({ b: BTN.JUMP }), mods, W); apex = Math.max(apex, m.y - y0); if (e.land) break; }
  assert.ok(apex > 1.38 && apex < 1.5, 'apex ' + apex.toFixed(3));
  // Jump buffer: pressing jump 0.1 s before landing still jumps.
  const b = newMover(0, 7, -20); b.grounded = false;
  let jumped = false;
  for (let i = 0; i < 120 && !jumped; i++) {
    const near = b.y - groundHeight(W, b.x, b.z, b.y + 1) < 0.25 && b.vy < 0;
    const e = stepMovement(b, cmd({ b: near ? BTN.JUMP : 0 }), mods, W);
    if (e.jump) jumped = true;
  }
  assert.ok(jumped, 'buffered jump fired on landing');
});

test('coyote time: jump right after running off a ledge', () => {
  // Run west off the north bridge rail-free end? Use the altar edge: walk off then press jump next tick.
  const m = newMover(0, 7.5, 4.0); m.facing = 0;
  let left = false, jumped = false;
  for (let i = 0; i < 120 && !jumped; i++) {
    const e = stepMovement(m, cmd({ my: 1, yaw: Math.PI }), mods, W);
    if (!m.grounded && !left) { left = true; const j = stepMovement(m, cmd({ my: 1, yaw: Math.PI, b: BTN.JUMP }), mods, W); jumped = j.jump; }
    void e;
  }
  assert.ok(left && jumped, 'coyote jump');
});

test('dash covers 5 m in 0.18 s and has a 3 s cooldown', () => {
  const m = newMover(0, 5, -19, Math.PI); run(m, cmd(), 2);
  const z0 = m.z; run(m, cmd({ my: 1, b: BTN.DASH }), 11);
  assert.ok(Math.abs(Math.abs(z0 - m.z) - 5) < 0.12, 'dash ' + (z0 - m.z).toFixed(2));
  assert.ok(Math.abs(m.dashCd - (CONFIG.move.dashCd - 11 / 60)) < 0.02);
});

test('sprint reaches 7.5 m/s in ~0.12 s and stamina drains 18/s', () => {
  const m = newMover(0, 5, -19, Math.PI); let k = 0;
  while (Math.hypot(m.vx, m.vz) < 7.49 && k < 60) { stepMovement(m, cmd({ my: 1, b: BTN.SPRINT }), mods, W); k++; }
  assert.ok(k / 60 <= 0.15, 'accel time ' + (k / 60).toFixed(3));
  run(m, cmd({ my: 1, b: BTN.SPRINT }), 60);
  assert.ok(Math.abs(m.stamina - (100 - 18 * (k + 60) / 60)) < 1.5, 'stamina ' + m.stamina.toFixed(1));
});

test('mantle: jumping into the 1.5 m altar edge climbs onto it', () => {
  // Tier 2 at y=6, altar top at 7.5, radius 4.5. Start 0.8 m outside the edge facing it.
  const m = newMover(0, 6, -5.4); run(m, cmd(), 2);
  let mantled = false;
  for (let i = 0; i < 90; i++) { const e = stepMovement(m, cmd({ my: 1, yaw: Math.PI, b: i < 10 ? BTN.JUMP : 0 }), mods, W); if (e.mantle) mantled = true; }
  assert.ok(mantled, 'mantle triggered');
  assert.ok(Math.abs(m.y - 7.5) < 0.01 && m.grounded, 'standing on the altar, y=' + m.y.toFixed(2));
});

test('no sliding on slopes when idle', () => {
  // Stand on an altar ramp and let go.
  const r = arena().solids.find((s) => s.t === 'ramp' && s.y1 > 7);
  const m = newMover(r.x, 7, r.z); run(m, cmd(), 30);
  const x = m.x, z = m.z; run(m, cmd(), 120);
  assert.ok(Math.hypot(m.x - x, m.z - z) < 1e-6 && m.grounded);
});

test('rails block walking off the main bridge; stuck stops movement', () => {
  const m = newMover(0, 5, -24, Math.PI / 2); run(m, cmd({ mx: 1, yaw: Math.PI, b: BTN.SPRINT }), 120);
  assert.ok(Math.abs(m.x) < 2 && m.y === 5, 'kept on the bridge');
  const s = newMover(0, 5, -25); const stuck = { ...mods, canMove: false, canJump: false, canDash: false };
  for (let i = 0; i < 60; i++) stepMovement(s, cmd({ my: 1, b: BTN.JUMP | BTN.DASH }), stuck, W);
  assert.ok(Math.hypot(s.x, s.z + 25) < 1e-6 && s.y === 5);
});

test('dash speed peaks mid-stride and a head-on collision stops it', () => {
  const m = newMover(0, 5, -20), speeds = [];
  for (let i = 0; i < 11; i++) {
    stepMovement(m, cmd({ my: -1, b: BTN.DASH }), mods, W);
    speeds.push(Math.abs(m.vz));
  }
  assert.ok(speeds[5] > speeds[0] && speeds[5] > speeds[10]);
  assert.ok(Math.abs(m.z + 25) < .05);
  const wall = newMover(0, 5, -24);
  run(wall, cmd({ mx: 1, b: BTN.DASH }), 5);
  assert.equal(wall.dashT, 0);
  assert.ok(Math.abs(wall.x) < 1.31 && Math.abs(wall.vx) < .01);
});
