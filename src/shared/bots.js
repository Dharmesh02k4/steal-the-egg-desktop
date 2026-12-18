// Server-side bots (05-tech §8). They produce the same input commands as people,
// so movement, cooldowns and rules are identical. Navigation uses the arena graph
// with jump links on stepping stones and the rope-bridge plank gaps.
import { CONFIG, DT, RISE_G, FALL_G } from './game.config.ts';
import { groundHeight, clearLine } from './collision.js';
import { BTN, ROLE, LIFE, EGG, PHASE, FX, emptyCmd } from './protocol.js';
import { hypot, sin, cos, atan2, abs, min, max, clamp, wrap, PI, sqrt } from './math.js';
import { cameraOrigin, stealers } from './match.js';

const C = CONFIG;

// ---------- navigation ----------
function astar(nodes, from, to, avoidStones) {
  if (from === to) return [to];
  const open = new Set([from]), came = new Map(), g = new Map([[from, 0]]), f = new Map([[from, 0]]);
  const goal = nodes[to];
  while (open.size) {
    let cur = -1, best = Infinity;
    for (const n of open) { const v = f.get(n); if (v < best) { best = v; cur = n; } }
    if (cur === to) {
      const path = [cur];
      while (came.has(cur)) { cur = came.get(cur); path.unshift(cur); }
      return path;
    }
    open.delete(cur);
    const a = nodes[cur];
    for (const l of a.links) {
      const b = nodes[l.to];
      let cost = hypot(a.x - b.x, a.z - b.z) + abs(a.y - b.y);
      if (l.type === 'jump') cost *= b.tag === 'stone' || a.tag === 'stone' ? (avoidStones ? 50 : 1.6) : 1.3;
      const ng = g.get(cur) + cost;
      if (ng < (g.get(l.to) ?? Infinity)) {
        came.set(l.to, cur); g.set(l.to, ng);
        f.set(l.to, ng + hypot(b.x - goal.x, b.z - goal.z));
        open.add(l.to);
      }
    }
  }
  return null;
}
function nearestNode(nodes, x, y, z, W) {
  let best = 0, bd = Infinity;
  for (const n of nodes) {
    const d = hypot(n.x - x, n.z - z) + abs(n.y - y) * 3;
    if (d < bd && (d < 4 || clearLine(W, { x, y: y + 0.8, z }, { x: n.x, y: n.y + 0.8, z: n.z }))) { bd = d; best = n.id; }
  }
  return best;
}

// ---------- perception ----------
function visible(M, W, a, b, maxRange) {
  const ax = a.mv.x, ay = a.mv.y + 1.5, az = a.mv.z, bx = b.mv.x, by = b.mv.y + 1.1, bz = b.mv.z;
  const d = hypot(bx - ax, by - ay, bz - az);
  if (d > maxRange) return false;
  if (a.fx[FX.BLIND] > 0 && d > 3) return false;
  for (const c of M.clouds) {
    // Smoke blocks vision for everyone.
    const t = clamp(((c.x - ax) * (bx - ax) + (c.y - ay) * (by - ay) + (c.z - az) * (bz - az)) / (d * d || 1));
    if (hypot(ax + (bx - ax) * t - c.x, ay + (by - ay) * t - c.y, az + (bz - az) * t - c.z) < C.smoke.cloudRadius * 0.8) return false;
  }
  return clearLine(W, { x: ax, y: ay, z: az }, { x: bx, y: by, z: bz });
}

// Yaw/pitch so the crosshair ray (from the approximate camera) passes through a world point.
function aimAt(p, tx, ty, tz) {
  const cmd = { yaw: p.cmd.yaw, pitch: p.cmd.pitch };
  for (let i = 0; i < 3; i++) {
    const o = cameraOrigin(p, cmd), dx = tx - o.x, dy = ty - o.y, dz = tz - o.z;
    cmd.yaw = atan2(-dx, -dz);
    cmd.pitch = atan2(dy, hypot(dx, dz));
  }
  return cmd;
}

const alive = (q) => q.life === LIFE.ALIVE;
const dist = (a, b) => hypot(a.mv.x - b.mv.x, a.mv.z - b.mv.z);

// ---------- main ----------
export function thinkBot(M, p, W) {
  const B = p.brain || (p.brain = {});
  const cmd = emptyCmd();
  cmd.yaw = p.cmd.yaw; cmd.pitch = 0; cmd.w = p.weapon;
  if (p.life === LIFE.ELIMINATED || p.life === LIFE.ESCAPED || p.life === LIFE.RESPAWNING) { B.path = null; return cmd; }
  const playing = M.phase === PHASE.HEIST || M.phase === PHASE.OVERTIME || M.phase === PHASE.ESCAPE;
  if (!playing) { B.path = null; return cmd; }
  const lvl = clamp(B.difficulty ?? M.difficulty ?? 1, 0, 2);
  B.react ??= {};
  B.t = (B.t || 0) + DT;

  const plan = p.role === ROLE.STEALER ? (M.phase === PHASE.ESCAPE ? stealerEscape(M, p, W, B) : stealerHeist(M, p, W, B))
    : p.role === ROLE.PROTECTOR ? protector(M, p, W, B) : hunter(M, p, W, B);

  // Movement toward the plan's goal along the nav graph.
  let mx = 0, mz = 0, sprint = plan.sprint !== false && (p.mv.stamina > 30 || plan.urgent || p.egg >= 0), jump = false;
  if (plan.goal) {
    const st = steer(M, p, W, B, plan.goal, plan.near ?? 0.8, plan.avoidStones || p.egg >= 0 || lvl < 2);
    mx = st.x; mz = st.z; jump = st.jump; if (st.walk) sprint = false; if (st.sprint && !p.mv.exhausted) sprint = true;
  }
  // Look direction: target if engaging, otherwise travel direction.
  if (plan.aim) {
    const a = aimAt(p, plan.aim.x, plan.aim.y, plan.aim.z), spread = C.bots.aimSpread[lvl] * (p.role === ROLE.HUNTER ? C.bots.hunterSpreadMul : 1);
    const wob = sin(B.t * 3.1 + p.seat) * spread, wob2 = cos(B.t * 2.3 + p.seat * 2) * spread * 0.6;
    cmd.yaw = wrap(a.yaw + wob); cmd.pitch = clamp(a.pitch + wob2, -1.2, 1.2);
  } else if (hypot(mx, mz) > 0.1) {
    const want = atan2(-mx, -mz);
    cmd.yaw = wrap(cmd.yaw + clamp(wrap(want - cmd.yaw), -6 * DT * 2, 6 * DT * 2));
    cmd.pitch = -0.15;
  }
  // World direction → camera-relative stick.
  const rx = cos(cmd.yaw), rz = -sin(cmd.yaw), fx = -sin(cmd.yaw), fz = -cos(cmd.yaw);
  cmd.mx = clamp(mx * rx + mz * rz, -1, 1);
  cmd.my = clamp(mx * fx + mz * fz, -1, 1);
  let b = 0;
  if (sprint && hypot(mx, mz) > 0.3) b |= BTN.SPRINT;
  if (jump) b |= BTN.JUMP;
  if (plan.fire) b |= BTN.FIRE;
  if (plan.interact) b |= BTN.INTERACT;
  if (plan.dash) b |= BTN.DASH;
  if (plan.slam) b |= BTN.SLAM;
  if (plan.claw) b |= BTN.CLAW;
  if (plan.reload) b |= BTN.RELOAD;
  // Jump: release for a tick if still held, then press and hold so it reaches full height.
  if (jump && !(B.jumpHold > 0)) {
    if (p.prevB & BTN.JUMP) b &= ~BTN.JUMP; else B.jumpHold = 0.25;
  }
  if (B.jumpHold > 0) { B.jumpHold -= DT; b |= BTN.JUMP; } else if (!jump || (p.prevB & BTN.JUMP)) b &= ~BTN.JUMP;
  cmd.b = b;
  if (plan.weapon !== undefined) cmd.w = plan.weapon;
  // Edge-trigger buttons need a release between presses.
  for (const k of ['DASH', 'SLAM', 'CLAW', 'RELOAD']) if ((b & BTN[k]) && (p.prevB & BTN[k])) cmd.b &= ~BTN[k];
  return cmd;
}

// Follow the nav graph; returns a world-space direction and whether to jump.
function steer(M, p, W, B, goal, near, avoidStones) {
  const A = M.layout, nodes = A.nav.nodes, m = p.mv;
  const out = { x: 0, z: 0, jump: false, walk: false, sprint: false };
  const dg = hypot(goal.x - m.x, goal.z - m.z);
  if (dg < near) return out;
  B.repath = (B.repath || 0) - DT;
  const goalKey = Math.round(goal.x) + ',' + Math.round(goal.z) + ',' + +avoidStones;
  // Never re-plan mid-air: the nearest node is usually the ledge behind us.
  if (m.grounded && (!B.path || B.repath <= 0 || (B.goalKey !== goalKey && B.repath < 0.9))) {
    const from = nearestNode(nodes, m.x, m.y, m.z, W), to = nearestNode(nodes, goal.x, goal.y ?? m.y, goal.z, W);
    B.path = astar(nodes, from, to, avoidStones) || [to];
    B.idx = 0; B.repath = 1.2 + Math.random() * 0.4; B.goalKey = goalKey;
    B.prev = { x: m.x, y: m.y, z: m.z };
  }
  // Advance along the path.
  let target = null, link = 'walk';
  while (B.idx < B.path.length) {
    const n = nodes[B.path[B.idx]];
    if (hypot(n.x - m.x, n.z - m.z) < (n.tag === 'stone' ? 0.6 : 1.1) && abs(n.y - m.y) < 1.2 && m.grounded) {
      B.prev = n; B.idx++; continue;
    }
    target = n;
    if (B.idx > 0) {
      const a = nodes[B.path[B.idx - 1]];
      link = a.links.find((l) => l.to === n.id)?.type || 'walk';
    }
    break;
  }
  // Last leg: straight to the goal if we can see it.
  if (!target || (B.idx >= B.path.length - 1 && dg < 10 && clearLine(W, { x: m.x, y: m.y + 0.6, z: m.z }, { x: goal.x, y: (goal.y ?? m.y) + 0.6, z: goal.z }) && link !== 'jump')) {
    target = { x: goal.x, y: goal.y ?? m.y, z: goal.z };
  }
  // Pure pursuit: aim a little ahead on the segment prev → target to stay on narrow bridges.
  const P = B.prev || m;
  let tx = target.x, tz = target.z;
  const sx = target.x - P.x, sz = target.z - P.z, sl = hypot(sx, sz);
  if (sl > 1 && link !== 'jump') {
    const u = clamp(((m.x - P.x) * sx + (m.z - P.z) * sz) / (sl * sl)) ;
    const ahead = clamp(u + 1.6 / sl);
    tx = P.x + sx * ahead; tz = P.z + sz * ahead;
  }
  let dx = tx - m.x, dz = tz - m.z, l = hypot(dx, dz) || 1;
  out.x = dx / l; out.z = dz / l;
  // In the air: steer to land on the target (brake instead of overshooting small stones).
  if (!m.grounded && (link === 'jump' || target.tag === 'stone')) {
    const ty = target.y ?? m.y;
    let tLand;
    if (m.vy > 0) { const up = m.vy / RISE_G, apex = m.y + (m.vy * m.vy) / (2 * RISE_G); tLand = up + sqrt(Math.max(0, 2 * (apex - ty)) / FALL_G) + 0.07; }
    else { const disc = m.vy * m.vy + 2 * FALL_G * (m.y - ty); tLand = disc > 0 ? (m.vy + sqrt(disc)) / FALL_G : 0.1; }
    const ddx = target.x - m.x, ddz = target.z - m.z, k = 1 / Math.max(0.12, tLand) / CONFIG.move.sprint;
    out.x = clamp(ddx * k, -1, 1); out.z = clamp(ddz * k, -1, 1);
    const l = hypot(out.x, out.z); if (l > 1) { out.x /= l; out.z /= l; }
    return out;
  }
  // Jumps: take off at the edge (no ground ahead) or when the next node is higher.
  if (link === 'jump') out.sprint = true;
  if (link === 'jump' || (target.y ?? m.y) > m.y + 0.45) {
    const ax = m.x + out.x * 0.45, az = m.z + out.z * 0.45;
    const g = groundHeight(W, ax, az, m.y + 0.3);
    const dropAhead = g < m.y - 0.5;
    const rise = (target.y ?? m.y) - m.y, d2 = hypot(target.x - m.x, target.z - m.z);
    if (link === 'jump' && m.grounded && (m.exhausted || m.stamina < 20) && hypot(target.x - m.x, target.z - m.z) > 1.5) {
      // Catch our breath before a sprint-only gap.
      if (dropAhead || groundHeight(W, m.x + out.x * 0.9, m.z + out.z * 0.9, m.y + 0.3) < m.y - 0.5) { out.x = out.z = 0; return out; }
    }
    if (m.grounded && (dropAhead || (rise > 0.45 && d2 < 2.2 + rise))) out.jump = true;
    // Slow down when lined up badly with a jump.
    if (link === 'jump' && !m.grounded) out.walk = false;
  }
  // Stuck detection: jump, then re-plan.
  B.stuckT = (B.stuckT || 0) + DT;
  if (B.stuckT > 0.8) {
    const moved = hypot(m.x - (B.sx ?? m.x), m.z - (B.sz ?? m.z));
    if (moved < 0.5) { out.jump = true; B.repath = 0; B.idx = Math.min(B.idx + 1, B.path.length - 1); }
    B.sx = m.x; B.sz = m.z; B.stuckT = 0;
  }
  return out;
}

// Reaction time: a target must be seen for `reaction` seconds before a bot engages.
function seen(B, q, vis, lvl) {
  const k = q.seat;
  B.react[k] = vis ? (B.react[k] || 0) + DT : 0;
  return B.react[k] >= C.bots.reaction[lvl];
}
const chest = (q, lead = 0) => ({ x: q.mv.x + q.mv.vx * lead, y: q.mv.y + 1.1 + q.mv.vy * lead * 0.5, z: q.mv.z + q.mv.vz * lead });

function nearestEnemy(M, p, W, filter, range, B, lvl) {
  let best = null, bd = Infinity;
  for (const q of M.players) {
    if (q.team === p.team || !filter(q)) continue;
    const d = dist(p, q);
    if (d > range) { B.react[q.seat] = 0; continue; }
    const vis = visible(M, W, p, q, range);
    if (!seen(B, q, vis, lvl)) continue;
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

// Stealer gun choice against a defender at distance d.
function gunPlan(M, p, W, B, lvl, plan) {
  const range = C.bots.fireRange[lvl];
  const foe = nearestEnemy(M, p, W, (q) => alive(q) && q.fx[FX.STUCK] <= 0 && (M.phase !== PHASE.ESCAPE || M.t >= C.hunter.graceSec), range, B, lvl);
  if (!foe) return plan;
  const d = dist(p, foe);
  let w = -1;
  if (d < C.gust.range - 1 && p.cd.gust <= 0 && (p.egg >= 0 || d < 3.5)) w = 2;
  else if (p.cd.glue <= 0 && foe.imm[FX.STUCK] <= 0 && d < range) w = 0;
  else if (p.cd.smoke <= 0 && d < 12 && foe.imm[FX.BLIND] <= 0) w = 1;
  if (w < 0) return plan;
  const speed = w === 0 ? C.glue.speed : C.smoke.speed;
  plan.aim = chest(foe, w === 2 ? 0 : d / speed);
  if (w === 0) plan.aim.y += 0.5 * C.glue.gravity * (d / speed) ** 2 * 0.6;
  plan.weapon = w;
  // Fire once the gun is selected and roughly lined up.
  plan.fire = p.weapon === w && abs(wrap(atan2(-(plan.aim.x - p.mv.x), -(plan.aim.z - p.mv.z)) - p.cmd.yaw)) < 0.25;
  return plan;
}

function stealerHeist(M, p, W, B) {
  const A = M.layout, lvl = B.difficulty ?? M.difficulty ?? 1, plan = {};
  if (p.egg >= 0) {
    let best = null, bd = Infinity;
    for (const v of A.vaults) { const d = hypot(v.x - p.mv.x, v.z - p.mv.z); if (d < bd) { bd = d; best = v; } }
    plan.goal = { x: best.x, y: C.arena.ground, z: best.z }; plan.near = 0.5; plan.avoidStones = true;
    const chaser = M.players.find((q) => q.role === ROLE.PROTECTOR && alive(q) && dist(p, q) < 4);
    if (chaser && p.mv.dashCd <= 0 && (B.t % 1) < DT * 2) plan.dash = true;
    return gunPlan(M, p, W, B, lvl, plan);
  }
  const dropped = M.eggs.filter((e) => e.state === EGG.DROPPED).sort((a, b) => hypot(a.x - p.mv.x, a.z - p.mv.z) - hypot(b.x - p.mv.x, b.z - p.mv.z))[0];
  const nestEggs = M.eggs.filter((e) => e.state === EGG.NEST);
  const target = dropped || nestEggs.sort((a, b) => ((a.id + p.seat) % M.eggs.length) - ((b.id + p.seat) % M.eggs.length))[0];
  if (!target) { const v = A.vaults[p.vault]; plan.goal = { x: v.x, y: C.arena.ground, z: v.z }; return plan; }
  const d = hypot(target.x - p.mv.x, target.z - p.mv.z);
  plan.goal = { x: target.x, y: target.y, z: target.z }; plan.near = 0.9;
  if (d < 1.3 && abs(p.mv.y + 0.5 - target.y) < 1.6) { plan.interact = true; plan.goal = null; }
  return gunPlan(M, p, W, B, lvl, plan);
}

function protector(M, p, W, B) {
  const A = M.layout, lvl = B.difficulty ?? M.difficulty ?? 1, plan = {};
  const carriers = M.players.filter((q) => q.role === ROLE.STEALER && alive(q) && q.egg >= 0);
  let target = null;
  for (const q of carriers) if (!target || dist(p, q) < dist(p, target)) target = q;
  if (!target) {
    const near = M.players.filter((q) => q.role === ROLE.STEALER && alive(q) && hypot(q.mv.x, q.mv.z) < 14 && q.fx[FX.PROTECT] <= 0);
    for (const q of near) if (!target || dist(p, q) < dist(p, target)) target = q;
  }
  const dropped = M.eggs.find((e) => e.state === EGG.DROPPED && hypot(e.x - p.mv.x, e.z - p.mv.z) < 18);
  if (dropped && (!target || dist(p, target) > 6)) { plan.goal = { x: dropped.x, y: dropped.y, z: dropped.z }; plan.near = 0.2; return plan; }
  if (target) {
    const d = dist(p, target), lead = clamp(d / 8, 0, 0.5);
    plan.goal = { x: target.mv.x + target.mv.vx * lead, y: target.mv.y, z: target.mv.z + target.mv.vz * lead }; plan.near = 0.3;
    plan.aim = chest(target);
    const react = seen(B, target, d < 6 && visible(M, W, p, target, 6), lvl);
    if (react && d < C.protector.tagRange + 0.2 && p.cd.tag <= 0) plan.fire = true;
    if (react && d > 2.5 && d < 5.5 && p.mv.dashCd <= 0 && lvl > 0) plan.dash = true;
    return plan;
  }
  // Guard the altar ring.
  const k = M.players.filter((q) => q.role === ROLE.PROTECTOR && q.seat < p.seat).length, a = (k / M.eggs.length) * PI * 2 + B.t * 0.15;
  plan.goal = { x: sin(a) * 6.5, y: A.tier2, z: cos(a) * 6.5 }; plan.near = 1; plan.sprint = false;
  return plan;
}

function activeZone(M, p) {
  let best = null, bd = Infinity;
  for (const z of M.zones) {
    if (z.state === 3) continue;
    const soon = z.state === 0 ? z.opensAt - M.t : 0;
    if (soon > 20) continue;
    // A closing zone is a trap: move on to the next one during the overlap.
    const d = hypot(z.x - p.mv.x, z.z - p.mv.z) + soon * 4 + (z.state === 2 ? 400 : 0);
    if (d < bd) { bd = d; best = z; }
  }
  return best;
}

function stealerEscape(M, p, W, B) {
  const lvl = B.difficulty ?? M.difficulty ?? 1, plan = {};
  const X = M.extraction;
  if (p.life === LIFE.DOWNED) {
    const mate = stealers(M).filter((q) => alive(q) && q !== p).sort((a, b) => dist(p, a) - dist(p, b))[0];
    if (mate) plan.goal = { x: mate.mv.x, y: mate.mv.y, z: mate.mv.z };
    plan.sprint = false; plan.near = 1;
    return plan;
  }
  // Revive a downed teammate if no Hunter is close to them.
  const downed = stealers(M).filter((q) => q.life === LIFE.DOWNED && dist(p, q) < 18).sort((a, b) => dist(p, a) - dist(p, b))[0];
  if (downed && !M.players.some((h) => h.role === ROLE.HUNTER && alive(h) && dist(h, downed) < 7) && p.egg < 0) {
    plan.goal = { x: downed.mv.x, y: downed.mv.y, z: downed.mv.z }; plan.near = 1.0;
    if (dist(p, downed) < 1.4) { plan.interact = true; plan.goal = null; }
    return gunPlan(M, p, W, B, lvl, plan);
  }
  const dropped = M.eggs.find((e) => e.state === EGG.DROPPED && hypot(e.x - p.mv.x, e.z - p.mv.z) < 14);
  if (dropped && p.egg < 0) {
    plan.goal = { x: dropped.x, y: dropped.y, z: dropped.z }; plan.near = 0.9;
    if (hypot(dropped.x - p.mv.x, dropped.z - p.mv.z) < 1.2) { plan.interact = true; plan.goal = null; }
    return gunPlan(M, p, W, B, lvl, plan);
  }
  const z = activeZone(M, p);
  const hurt = p.hp < 55;
  if (X && X.arrived && (p.egg >= 0 || !M.eggs.some((e) => e.state === EGG.CARRIED || e.state === EGG.DROPPED)) && !(hurt && z && z.state < 3 && hypot(z.x - p.mv.x, z.z - p.mv.z) < 12)) {
    plan.goal = { x: X.x, y: C.arena.ground, z: X.z }; plan.near = 0.6; plan.avoidStones = true;
  } else if (p.egg < 0) {
    // Escort the nearest carrier.
    const carrier = stealers(M).filter((q) => alive(q) && q.egg >= 0 && q !== p).sort((a, b) => dist(p, a) - dist(p, b))[0];
    if (carrier && dist(p, carrier) > 4) plan.goal = { x: carrier.mv.x, y: carrier.mv.y, z: carrier.mv.z };
    else if (z) plan.goal = { x: z.x, y: C.arena.ground, z: z.z };
    plan.near = 2.5;
  } else if (z) {
    plan.goal = { x: z.x, y: C.arena.ground, z: z.z }; plan.near = 2.2; plan.avoidStones = true;
  }
  if (p.mv.y < M.lava + 0.4) plan.goal = { x: p.mv.x * 0.9, y: C.arena.ground, z: p.mv.z * 0.9 };
  return gunPlan(M, p, W, B, lvl, plan);
}

function hunter(M, p, W, B) {
  const lvl = B.difficulty ?? M.difficulty ?? 1, plan = {}, H = C.hunter;
  if (M.t < H.graceSec) return plan;
  const downed = M.players.filter((q) => q.role === ROLE.STEALER && q.life === LIFE.DOWNED).sort((a, b) => dist(p, a) - dist(p, b))[0];
  const dropped = M.eggs.filter((e) => e.state === EGG.DROPPED).sort((a, b) => hypot(a.x - p.mv.x, a.z - p.mv.z) - hypot(b.x - p.mv.x, b.z - p.mv.z))[0];
  const targets = M.players.filter((q) => q.role === ROLE.STEALER && alive(q));
  let chase = null;
  for (const q of targets) {
    const score = dist(p, q) - (q.egg >= 0 ? 12 : 0) + (q.zone ? 30 : 0);
    if (!chase || score < chase.s) chase = { q, s: score };
  }
  if (dropped && hypot(dropped.x - p.mv.x, dropped.z - p.mv.z) < 22) {
    plan.goal = { x: dropped.x, y: dropped.y, z: dropped.z }; plan.near = 0.9;
    if (hypot(dropped.x - p.mv.x, dropped.z - p.mv.z) < 1.3) { plan.interact = true; plan.goal = null; }
  } else if (downed && dist(p, downed) < 20) {
    plan.goal = { x: downed.mv.x, y: downed.mv.y, z: downed.mv.z }; plan.near = 0.9;
    if (dist(p, downed) < 1.3) { plan.interact = true; plan.goal = null; }
  } else if (chase) {
    const q = chase.q;
    plan.goal = { x: q.mv.x, y: q.mv.y, z: q.mv.z }; plan.near = 2;
  } else {
    const z = M.zones.find((zz) => zz.state === 1 || zz.state === 2) || M.zones[0];
    if (z) plan.goal = { x: z.x + sin(B.t * 0.3 + p.seat) * 8, y: C.arena.ground, z: z.z + cos(B.t * 0.3 + p.seat) * 8 };
    plan.sprint = false;
  }
  // Shoot the nearest visible Stealer (with lead and spread), in short bursts.
  const range = C.bots.hunterRange[lvl];
  const foe = nearestEnemy(M, p, W, (q) => q.role === ROLE.STEALER && alive(q) && !q.zone && q.fx[FX.PROTECT] <= 0, range, B, lvl);
  if (foe && !plan.interact) {
    const d = dist(p, foe);
    plan.aim = chest(foe, d / H.blasterSpeed);
    B.pause = (B.pause || 0) - DT;
    if (p.ammo > 0 && p.reload <= 0 && B.pause <= 0) {
      plan.fire = true;
      if (p.cd.blaster <= 0) { B.shots = (B.shots || 0) + 1; if (B.shots >= C.bots.burst[lvl]) { B.shots = 0; B.pause = C.bots.burstPause[lvl]; } }
    }
    if (d < H.clawRange && p.cd.claw <= 0) plan.claw = true;
    if (d < 3.5 && p.cd.slam <= 0 && p.mv.grounded && lvl > 0) plan.slam = true;
    if (d > 6 && d < 10 && p.mv.dashCd <= 0 && lvl === 2) plan.dash = true;
  } else if (p.ammo < H.blasterMag && p.reload <= 0) plan.reload = true;
  return plan;
}
void sqrt; void min; void max;
