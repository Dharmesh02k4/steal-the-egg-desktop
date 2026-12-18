// Kinematic character controller (04-movement). Pure function of (state, command, modifiers):
// the client runs it for prediction and the host runs it as the authority.
import { CONFIG, RISE_G, JUMP_V, FALL_G, DT } from './game.config.ts';
import { groundHeight, pushOut, highestAt } from './collision.js';
import { BTN } from './protocol.js';
import { sin, cos, hypot, atan2, min, max, abs, sqrt, wrap, DEG, clamp } from './math.js';

const M = CONFIG.move;
// Integrate a smooth push-off and deceleration over each tick. The curve
// starts and finishes at running speed and preserves the five-metre distance.
function dashSpeed(remaining, exit, dt) {
  const a = 1 - remaining / M.dashTime, b = min(1, a + dt / M.dashTime);
  const easing = (t) => t * t * (3 - 2 * t);
  return exit + (M.dashDist - exit * M.dashTime) * (easing(b) - easing(a)) / dt;
}
const AIR_STEP = 0.15;

export function newMover(x = 0, y = 0, z = 0, facing = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, facing,
    grounded: true, coyote: 0, buffer: 0, jumping: false,
    dashT: 0, dashCd: 0, dashX: 0, dashZ: 0, airDash: false,
    mantleT: 0, mantleLen: 0, m0x: 0, m0y: 0, m0z: 0, m1x: 0, m1y: 0, m1z: 0, mdx: 0, mdz: 0,
    stagger: 0, knocked: false, stamina: M.stamina, regen: 0, exhausted: false, sprinting: false,
    slam: 0, prevB: 0, landVy: 0, ground: y,
  };
}

// Fields that fully describe the mover. Sent to the owner for reconciliation.
export const MOVER_KEYS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'facing', 'grounded', 'coyote', 'buffer', 'jumping', 'dashT', 'dashCd', 'dashX', 'dashZ', 'airDash', 'mantleT', 'mantleLen', 'm0x', 'm0y', 'm0z', 'm1x', 'm1y', 'm1z', 'mdx', 'mdz', 'stagger', 'knocked', 'stamina', 'regen', 'exhausted', 'slam', 'prevB'];
// Authoritative state is quantised every tick at the wire precision, so a client replaying
// its pending inputs from a snapshot starts from exactly the host's numbers.
const Q = 10000;
const NUM_KEYS = MOVER_KEYS.filter((k) => k !== 'prevB' && !['grounded', 'jumping', 'airDash', 'knocked', 'exhausted'].includes(k));
export function quantizeMover(m) { for (const k of NUM_KEYS) m[k] = Math.round(m[k] * Q) / Q; return m; }
export function packMover(m) {
  return MOVER_KEYS.map((k) => (typeof m[k] === 'boolean' ? +m[k] : k === 'prevB' ? m[k] : Math.round(m[k] * Q)));
}
export function unpackMover(a, into = newMover()) {
  MOVER_KEYS.forEach((k, i) => {
    const v = a[i];
    into[k] = typeof into[k] === 'boolean' ? !!v : (k === 'prevB' ? v | 0 : v / Q);
  });
  return into;
}
export function copyMover(a, b = newMover()) { for (const k of MOVER_KEYS) b[k] = a[k]; b.sprinting = a.sprinting; b.landVy = a.landVy; b.ground = a.ground; return b; }

export const defaultMods = () => ({
  speedMul: 1, jumpMul: 1, dashCdMul: 1, canMove: true, canJump: true, canDash: true, canSprint: true,
  canMantle: true, crawl: false, blockVault: false, frozen: false, canSlam: false, faceAim: false,
});

// Movement events produced by one step (cosmetic on the client, rules on the host).
export const events = { jump: false, land: false, dash: false, mantle: false, slamStart: false, slamImpact: false, landVy: 0 };

const pos = { x: 0, z: 0 };

export function stepMovement(m, cmd, mods, world, dt = DT) {
  events.jump = events.land = events.dash = events.mantle = events.slamStart = events.slamImpact = false;
  const b = cmd.b, pressed = b & ~m.prevB;
  m.prevB = b;
  m.dashCd = max(0, m.dashCd - dt);
  m.stagger = max(0, m.stagger - dt);
  m.buffer = pressed & BTN.JUMP ? M.buffer : max(0, m.buffer - dt);
  m.coyote = m.grounded ? M.coyote : max(0, m.coyote - dt);

  if (mods.frozen) {
    m.vx = m.vz = 0; m.dashT = 0; m.mantleT = 0; m.sprinting = false;
    const vy0 = m.vy;
    if (!m.grounded) { m.vy = max(-M.maxFall, m.vy - FALL_G * dt); }
    integrate(m, mods, world, dt, (vy0 + m.vy) / 2);
    return events;
  }

  // ---- Mantle in progress: scripted arc onto the ledge ----
  if (m.mantleT > 0) {
    m.mantleT = max(0, m.mantleT - dt);
    const t = 1 - m.mantleT / (m.mantleLen || M.mantleSec), up = clamp(t / 0.6), e = up * (2 - up), f = t * t * (3 - 2 * t);
    m.x = m.m0x + (m.m1x - m.m0x) * f;
    m.z = m.m0z + (m.m1z - m.m0z) * f;
    m.y = m.m0y + (m.m1y - m.m0y) * e;
    m.vx = m.vz = m.vy = 0;
    if (m.mantleT === 0) {
      m.y = m.m1y; m.grounded = true; m.ground = m.y; m.airDash = false; m.knocked = false;
      m.vx = m.mdx * M.walk * 0.6; m.vz = m.mdz * M.walk * 0.6;
    }
    return events;
  }

  // ---- Input in camera space → world ----
  let ix = cmd.mx, iz = cmd.my;
  const il = hypot(ix, iz);
  if (il > 1) { ix /= il; iz /= il; }
  const control = m.stagger <= 0 && mods.canMove;
  const cy = cos(cmd.yaw), sy = sin(cmd.yaw);
  let wx = ix * cy - iz * sy, wz = -ix * sy - iz * cy;
  if (!control) wx = wz = 0;
  const wl = hypot(wx, wz);

  // ---- Sprint + stamina ----
  const wantSprint = !!(b & BTN.SPRINT) && wl > 0.1 && mods.canSprint && control && !m.exhausted && !mods.crawl;
  m.sprinting = wantSprint && m.stamina > 0;
  if (m.sprinting) {
    m.stamina = max(0, m.stamina - M.sprintDrain * dt);
    m.regen = M.regenDelay;
    if (m.stamina === 0) m.exhausted = true;
  } else if (m.regen > 0) m.regen = max(0, m.regen - dt);
  else {
    m.stamina = min(M.stamina, m.stamina + M.staminaRegen * dt);
    if (m.exhausted && m.stamina >= M.sprintRestart) m.exhausted = false;
  }

  // ---- Dash (replaces push): 5 m in 0.18 s, one air dash per airtime ----
  if ((pressed & BTN.DASH) && mods.canDash && control && m.dashCd <= 0 && m.dashT <= 0 && (m.grounded || !m.airDash) && !mods.crawl) {
    let dx = wx, dz = wz;
    if (wl < 0.1) { dx = sin(m.facing); dz = cos(m.facing); } else { dx /= wl; dz /= wl; }
    m.dashX = dx; m.dashZ = dz; m.dashT = M.dashTime; m.dashCd = M.dashCd * mods.dashCdMul;
    if (!m.grounded) m.airDash = true;
    m.facing = atan2(dx, dz); m.slam = 0; m.jumping = false;
    events.dash = true;
  }

  const grounded = m.grounded;
  let vy0 = m.vy;
  if (m.dashT > 0) {
    // Last partial tick blends into the exit speed so the dash covers exactly dashDist.
    const s = dashSpeed(m.dashT, M.sprint * mods.speedMul, dt);
    m.vx = m.dashX * s; m.vz = m.dashZ * s; m.vy = vy0 = 0;
    m.dashT = max(0, m.dashT - dt);
  } else {
    // ---- Horizontal acceleration ----
    const top = (mods.crawl ? CONFIG.down.crawlSpeed : m.sprinting ? M.sprint : M.walk) * mods.speedMul;
    let tx = wx * top, tz = wz * top;
    // Airborne: holding a direction keeps momentum above top speed (steer, don't brake).
    if (!grounded && wl > 0.01) {
      const sp = hypot(m.vx, m.vz), tl = top * wl;
      if (sp > tl && (m.vx * wx + m.vz * wz) > 0) { const k = sp / tl; tx *= k; tz *= k; }
    }
    let rate = (wl > 0.01 ? M.accel : M.decel) * (grounded ? 1 : m.knocked ? M.knockAirControl : M.airControl);
    // Plant the lead foot to brake on reversals. Cargo slows the push-off
    // without changing the jump envelope or taking away air steering.
    if (grounded && control && wl > .01) {
      const along = (m.vx * wx + m.vz * wz) / wl;
      rate *= along < 0 ? 1 + .4 * min(1, -along / M.walk) : sqrt(mods.speedMul);
    }
    if (!mods.canMove && grounded) rate = 1e9; // stuck: feet glued
    const dvx = tx - m.vx, dvz = tz - m.vz, dl = hypot(dvx, dvz), step = rate * dt;
    if (dl <= step) { m.vx = tx; m.vz = tz; } else { m.vx += (dvx / dl) * step; m.vz += (dvz / dl) * step; }

    // ---- Jump: buffer + coyote, height scales with v² ----
    if (m.buffer > 0 && (m.grounded || m.coyote > 0) && mods.canJump && control && !mods.crawl) {
      m.vy = JUMP_V * sqrt(mods.jumpMul);
      m.grounded = false; m.coyote = 0; m.buffer = 0; m.jumping = true;
      events.jump = true;
    }
    // ---- Hunter Ground Slam: leap, then dive ----
    if ((pressed & BTN.SLAM) && mods.canSlam && control && m.slam === 0) {
      m.slam = 1; m.jumping = false;
      if (m.grounded || m.vy < CONFIG.hunter.slamLeapVy * 0.5) { m.vy = CONFIG.hunter.slamLeapVy; m.grounded = false; }
      events.slamStart = true;
    }
    if (events.jump || events.slamStart) vy0 = m.vy;
    if (m.slam === 1 && m.vy <= 1.5) { m.slam = 2; }
    if (m.slam === 2) m.vy = CONFIG.hunter.slamDiveVy;
    // ---- Variable jump: release while rising cuts vy once ----
    if (m.jumping && !(b & BTN.JUMP) && m.vy > 0) { m.vy *= M.jumpCut; m.jumping = false; }
    if (m.vy <= 0) m.jumping = false;
    // ---- Gravity: rise, fall ×1.6, apex hang ×0.6 ----
    if (!m.grounded && m.slam !== 2) {
      let g = m.vy > 0 ? RISE_G : FALL_G;
      if (abs(m.vy) < M.apexHangVy) g *= M.apexHangMul;
      m.vy = max(-M.maxFall, m.vy - g * dt);
    }
  }

  // ---- Facing: toward aim when shooting, else toward motion (720°/s) ----
  let target = m.facing;
  const sp = hypot(m.vx, m.vz);
  if (mods.faceAim || (b & (BTN.AIM | BTN.FIRE))) target = wrap(cmd.yaw + Math.PI);
  else if (sp > 0.6 && control) target = atan2(m.vx, m.vz);
  const turn = M.turnRate * DEG * dt, dA = wrap(target - m.facing);
  m.facing = wrap(m.facing + clamp(dA, -turn, turn));

  // Midpoint vertical integration keeps the jump apex at exactly jumpHeight.
  const blocked = integrate(m, mods, world, dt, (vy0 + m.vy) / 2);
  if (blocked && m.dashT > 0 && hypot(m.vx, m.vz) < M.walk) m.dashT = 0;

  // ---- Mantle: airborne, pushing forward into a 0.6–1.3 m ledge ----
  if (blocked && !m.grounded && m.dashT <= 0 && mods.canMantle && control && m.stagger <= 0 && m.vy > M.mantleMinVy && wl > 0.3 && m.slam === 0) {
    const dx = wx / wl, dz = wz / wl, bl = hypot(blocked.x, blocked.z);
    if (bl > 1e-6 && (blocked.x * dx + blocked.z * dz) / bl < -0.2) tryMantle(m, dx, dz, mods, world);
  }
  return events;
}

function tryMantle(m, dx, dz, mods, world) {
  const reach = M.radius + M.mantleReach, px = m.x + dx * reach, pz = m.z + dz * reach;
  const top = groundHeight(world, px, pz, m.y + M.mantleMax, mods);
  const rise = top - m.y;
  // 0.6–1.3 m from a standing jump; while airborne any lip above the air step pops up too (no bonking).
  if (!(rise >= (m.grounded ? M.mantleMin : M.mantleAirMin) && rise <= M.mantleMax)) return;
  // Clearance: nothing taller at the landing spot or beside it.
  const lx = -dz * 0.3, lz = dx * 0.3;
  for (const [ox, oz] of [[0, 0], [lx, lz], [-lx, -lz]]) if (highestAt(world, px + ox, pz + oz, mods) > top + 0.02) return;
  m.mantleT = M.mantleSec * clamp(0.45 + rise / M.mantleMax * 0.55, 0.45, 1);
  m.mantleLen = m.mantleT;
  m.m0x = m.x; m.m0y = m.y; m.m0z = m.z;
  m.m1x = px + dx * 0.1; m.m1y = top; m.m1z = pz + dz * 0.1;
  m.mdx = dx; m.mdz = dz; m.vx = m.vy = m.vz = 0; m.dashT = 0; m.jumping = false;
  m.facing = atan2(dx, dz);
  events.mantle = true;
}

// Move with substeps; resolve walls, ground, step-up and snap-down.
const blockOut = { x: 0, z: 0 };
function integrate(m, mods, world, dt, vyAvg = m.vy) {
  const disp = max(hypot(m.vx, m.vz), abs(vyAvg)) * dt;
  const n = Math.max(1, Math.ceil(disp / M.maxSubstep)), h = dt / n;
  let blocked = null;
  for (let i = 0; i < n; i++) {
    const tol = m.grounded ? M.stepHeight : AIR_STEP;
    pos.x = m.x + m.vx * h; pos.z = m.z + m.vz * h;
    const p = pushOut(world, pos, M.radius, m.y, m.y + M.height, tol, mods);
    if (p.hit) {
      blockOut.x = p.x; blockOut.z = p.z; blocked = blockOut;
      // Remove the velocity component into the wall so we slide along it.
      const l = hypot(p.x, p.z);
      if (l > 1e-6) {
        const nx = p.x / l, nz = p.z / l, into = m.vx * nx + m.vz * nz;
        if (into < 0) { m.vx -= into * nx; m.vz -= into * nz; }
      }
    }
    m.x = pos.x; m.z = pos.z;
    const vyBefore = m.vy;
    const ny = m.y + vyAvg * h;
    const ground = groundHeight(world, m.x, m.z, max(m.y, ny) + tol, mods);
    if (m.vy <= 0 && ny <= ground + 1e-4) {
      if (!m.grounded) {
        events.land = true; events.landVy = -vyBefore; m.landVy = -vyBefore; m.airDash = false; m.knocked = false;
        if (m.slam) { events.slamImpact = true; m.slam = 0; }
      }
      m.y = ground; m.vy = 0; m.grounded = true;
    } else if (m.grounded && m.vy <= 0 && ground >= m.y - M.snapDown) {
      m.y = ground; m.vy = 0;
    } else {
      m.y = ny; m.grounded = false;
    }
    m.ground = ground;
  }
  return blocked;
}

// Jump arithmetic used by tests and level design (04 §2 "Result").
export function jumpDistance(speed, jumpMul = 1) {
  const v = JUMP_V * Math.sqrt(jumpMul), rise = v / RISE_G, h = (v * v) / (2 * RISE_G);
  return speed * (rise + Math.sqrt((2 * h) / FALL_G));
}
