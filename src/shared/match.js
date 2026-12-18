// Authoritative match simulation: Heist → Eruption → Escape (one round).
// Runs at 60 Hz in the host's room worker. Pure data in, pure data out.
import { CONFIG, DT, RISE_G, FALL_G } from './game.config.ts';
import { arena } from './arena.js';
import { buildWorld, raycast, clearLine, groundHeight } from './collision.js';
import { newMover, stepMovement, defaultMods, packMover, quantizeMover } from './movement.js';
import { BTN, ROLE, LIFE, EGG, PHASE, FX, FX_COUNT, emptyCmd } from './protocol.js';
import { hypot, sin, cos, atan2, min, max, abs, sqrt, clamp, wrap, aimDir, DEG, rng, PI, round } from './math.js';
import { thinkBot } from './bots.js';

const C = CONFIG;
const worlds = new WeakMap();
export function world(id) {
  const layout = arena(id);
  if (!worlds.has(layout)) worlds.set(layout, buildWorld(layout));
  return worlds.get(layout);
}

const HIST = 16; // rewind buffer (ticks)

export function createMatch({ seats, arenaId, round = 0, stealerTeam = 'A', score = { A: 0, B: 0 }, suddenDeath = false, seed = 1, difficulty = 1 }) {
  const A = arena(arenaId);
  const M = {
    layout: A,
    phase: PHASE.PRE, t: 0, tick: 0, round, stealerTeam, score: { ...score }, suddenDeath, difficulty,
    heistLen: suddenDeath ? C.match.suddenDeathHeistSec : C.match.heistSec,
    overtime: 0, players: [], eggs: [], proj: [], clouds: [], puddles: [], zones: [], extraction: null,
    lava: C.arena.lava, lavaFrom: C.arena.lava, lavaRiseAt: -1, geysers: A.isles.map((i) => ({ x: i.geyser.x, y: i.geyser.y, z: i.geyser.z, phase: i.geyser.phase, warned: false, fired: -1 })),
    events: [], rng: rng(seed), result: null, nextId: 1, stolen: 0, stealTimes: [], lastStand: false, released: false,
    flags: {}, roundStats: {},
  };
  for (const s of seats) {
    const team = s.team, role = team === stealerTeam ? ROLE.STEALER : ROLE.PROTECTOR;
    const p = {
      seat: s.seat, name: s.name, team, bot: !!s.bot, look: s.look, role, life: LIFE.ALIVE, hp: C.stealer.hp,
      mv: newMover(), cmd: emptyCmd(), fx: new Float64Array(FX_COUNT), imm: new Float64Array(FX_COUNT),
      cd: { glue: 0, smoke: 0, gust: 0, tag: 0, claw: 0, blaster: 0, slam: 0, net: 0 }, ammo: C.hunter.blasterMag, reload: 0,
      weapon: 0, egg: -1, vault: s.vault ?? defaultVault(s.seat), respawn: 0, bleed: 0,
      inter: { kind: 0, target: -1, t: 0 }, act: 0, actT: 0, windup: 0,
      hist: new Float32Array(HIST * 3), rtt: 0, zone: false, extractT: 0, lastAttacker: -1,
      stats: { steal: 0, extract: 0, bust: 0, down: 0, execute: 0, secure: 0, revive: 0, hit: 0, damage: 0 },
      brain: s.bot ? { difficulty } : null,
    };
    M.players.push(p);
  }
  A.eggSpots.slice(0, stealers(M).length).forEach((e, i) => M.eggs.push({ id: i, state: EGG.NEST, x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, carrier: -1, vault: -1, t: 0, fx: 0, fy: 0, fz: 0, thrower: -1, prog: 0 }));
  for (const p of M.players) spawn(M, p);
  return M;
}
const defaultVault = (seat) => seat % 4;
export const stealers = (M) => M.players.filter((p) => p.role === ROLE.STEALER);
export const defenders = (M) => M.players.filter((p) => p.role !== ROLE.STEALER);
const ev = (M, ...e) => M.events.push(e);
export const isEnemy = (a, b) => a.team !== b.team;
export const phaseLength = (M) => [C.match.preRoundSec, M.heistLen, C.match.overtimeMaxSec, C.match.eruptionSec, C.match.escapeSec, 1e9][M.phase];

function spawn(M, p) {
  const A = M.layout;
  let s;
  if (p.role === ROLE.STEALER) {
    const v = A.vaults[p.vault];
    const k = M.players.filter((q) => q.role === ROLE.STEALER && q.vault === p.vault && q.seat < p.seat).length;
    s = v.spawns[k % 4];
  } else {
    const k = M.players.filter((q) => q.role !== ROLE.STEALER && q.seat < p.seat).length;
    s = A.protectorSpawns[k % 4];
  }
  const keep = p.mv;
  p.mv = newMover(s.x, s.y, s.z, s.facing);
  p.mv.stamina = keep.stamina ?? C.move.stamina;
  p.fx.fill(0); p.imm.fill(0);
  p.fx[FX.PROTECT] = p.role === ROLE.STEALER ? C.stealer.spawnProtectSec : C.protector.spawnProtectSec;
  p.inter.kind = 0; p.extractT = 0; p.act = 0; p.windup = 0;
  for (let i = 0; i < HIST; i++) { p.hist[i * 3] = s.x; p.hist[i * 3 + 1] = s.y; p.hist[i * 3 + 2] = s.z; }
}

// Vault choice during the pre-round (05-tech `select_vault`).
export function pickVault(M, seat, vault) {
  const p = M.players.find((q) => q.seat === seat);
  if (!p || M.phase !== PHASE.PRE || p.role !== ROLE.STEALER || !(vault >= 0 && vault < 4)) return;
  p.vault = vault;
  for (const q of stealers(M)) spawn(M, q);
}

// ---------------- movement modifiers (shared with client prediction) ----------------
export function modsFor(p, phase, t, slamReady) {
  const m = defaultMods();
  const carrying = p.egg >= 0;
  const stuck = p.fx[FX.STUCK] > 0, rooted = p.fx[FX.ROOT] > 0, downed = p.life === LIFE.DOWNED;
  m.frozen = phase === PHASE.PRE || phase === PHASE.ERUPTION || phase === PHASE.END || p.life === LIFE.RESPAWNING || p.life === LIFE.ELIMINATED || p.life === LIFE.ESCAPED ||
    (phase === PHASE.ESCAPE && p.role === ROLE.HUNTER && t < C.hunter.graceSec);
  m.canMove = !stuck && !rooted;
  m.canJump = !stuck && !downed;
  m.canDash = !stuck && !downed && !rooted;
  m.canMantle = !stuck && !downed;
  m.canSprint = !downed;
  m.crawl = downed;
  m.speedMul = (carrying ? C.stealer.carrySpeedMul : 1) * (p.fx[FX.SLOW] > 0 ? C.glue.slowMul : 1);
  m.jumpMul = carrying ? C.stealer.carryJumpMul : 1;
  m.dashCdMul = carrying ? C.move.dashCarryMul : 1;
  m.blockVault = p.role === ROLE.PROTECTOR && (phase === PHASE.HEIST || phase === PHASE.OVERTIME);
  m.canSlam = p.role === ROLE.HUNTER && slamReady && phase === PHASE.ESCAPE;
  return m;
}

// ---------------- main step ----------------
export function stepMatch(M, cmds) {
  M.tick++;
  TICK_REF = M.tick;
  M.t = M.hold != null ? M.hold : M.t + DT;
  const W = world(M.layout.spec.id);
  const len = phaseLength(M);
  // Bots think with the same inputs as people.
  for (const p of M.players) {
    if (p.bot) p.cmd = thinkBot(M, p, W);
    else if (cmds[p.seat]) p.cmd = cmds[p.seat];
  }
  for (const p of M.players) stepPlayer(M, p, W);
  stepProjectiles(M, W);
  stepEggs(M, W);
  stepHazards(M, W);
  for (const p of M.players) record(p, M.tick);
  if (M.phase === PHASE.PRE && M.t >= len) setPhase(M, PHASE.HEIST);
  else if (M.phase === PHASE.HEIST) stepHeistClock(M, len);
  else if (M.phase === PHASE.OVERTIME) {
    if (!eggInPlay(M) || M.t >= len) endHeist(M);
  } else if (M.phase === PHASE.ERUPTION && M.t >= len) setPhase(M, PHASE.ESCAPE);
  else if (M.phase === PHASE.ESCAPE) stepEscapeClock(M, len);
  return M.result;
}

function setPhase(M, phase) {
  M.phase = phase; M.t = 0;
  ev(M, 'phase', phase);
  if (phase === PHASE.HEIST) for (const p of M.players) p.fx[FX.PROTECT] = max(p.fx[FX.PROTECT], 1);
  if (phase === PHASE.ERUPTION) beginEruption(M);
  if (phase === PHASE.ESCAPE) { M.released = false; for (const p of M.players) if (p.role === ROLE.STEALER) p.fx[FX.PROTECT] = C.stealer.spawnProtectSec; }
}

const eggInPlay = (M) => M.eggs.some((e) => e.state === EGG.CARRIED || e.state === EGG.TOSSED);
function stepHeistClock(M, len) {
  if (M.eggs.every((e) => e.state === EGG.VAULT)) return endHeist(M);
  if (M.t >= len) {
    if (eggInPlay(M)) { setPhase(M, PHASE.OVERTIME); ev(M, 'overtime'); } else endHeist(M);
  }
}
function endHeist(M) {
  for (const p of M.players) { p.egg = -1; p.inter.kind = 0; }
  for (const e of M.eggs) if (e.state !== EGG.VAULT && e.state !== EGG.NEST) flyBack(M, e, true);
  M.stolen = M.eggs.filter((e) => e.state === EGG.VAULT).length;
  if (M.stolen === 0 || M.suddenDeath) return finish(M, M.stolen === 0 ? 'The nest held. No eggs were stolen.' : 'Heist over.');
  setPhase(M, PHASE.ERUPTION);
}

function beginEruption(M) {
  const A = M.layout;
  ev(M, 'eruption');
  M.proj.length = 0; M.clouds.length = 0; M.puddles.length = 0;
  // Protectors transform into Hunters at the Nest.
  for (const p of M.players) {
    if (p.role === ROLE.PROTECTOR) p.role = ROLE.HUNTER;
    p.life = LIFE.ALIVE; p.hp = C.stealer.hp; p.egg = -1; p.respawn = 0; p.bleed = 0;
    for (const k in p.cd) p.cd[k] = 0;
    p.ammo = C.hunter.blasterMag; p.reload = 0;
    spawn(M, p);
  }
  // Each Stealer leaves its vault holding a stolen egg.
  const stolen = M.eggs.filter((e) => e.state === EGG.VAULT);
  const crew = stealers(M).sort((a, b) => a.seat - b.seat);
  stolen.forEach((e, i) => {
    const p = crew[i % crew.length];
    if (p.egg >= 0) { e.state = EGG.LOST; return; }
    p.egg = e.id; e.state = EGG.CARRIED; e.carrier = p.seat; e.vault = -1;
  });
  for (const e of M.eggs) if (e.state === EGG.NEST) e.state = EGG.LOST; // unstolen eggs stay home
  // Zone schedule (derived): random isles, then a vault, then the isle next to extraction.
  const r = M.rng, isles = [0, 1, 2, 3].sort(() => r() - 0.5);
  const ex = isles[2];
  M.extraction = { isle: ex, at: C.extraction.arriveAt, x: A.isles[ex].x, z: A.isles[ex].z, warned: false, arrived: false };
  const nearVault = [ex, (ex + 1) % 4][r() < 0.5 ? 0 : 1]; // vaults adjacent to isle ex are ex and ex+1
  M.zones = C.zones.schedule.map((z, i) => {
    let kind = 0, idx = isles[i % 4];
    if (z.site === 'vault') { kind = 1; idx = (isles[1] + 1) % 4; }
    if (z.site === 'nearExtraction') { kind = 1; idx = nearVault; }
    const site = kind ? A.vaults[idx] : A.isles[idx];
    return { kind, idx, x: site.x, z: site.z, r: C.zones.radius, opensAt: z.opensAt, closesAt: z.closesAt, state: 0 };
  });
}

function stepEscapeClock(M, len) {
  const t = M.t, X = M.extraction;
  if (!M.released && t >= C.hunter.graceSec) { M.released = true; ev(M, 'released'); }
  M.zones.forEach((z, i) => {
    if (z.state === 0 && t >= z.opensAt) { z.state = 1; ev(M, 'zoneOpen', i); }
    if (z.state === 1 && t >= z.closesAt - C.zones.warnSec) { z.state = 2; ev(M, 'zoneWarn', i); }
    if (z.state === 2 && t >= z.closesAt) { z.state = 3; ev(M, 'zoneClose', i); }
  });
  if (!X.warned && t >= X.at - C.extraction.warnSec) { X.warned = true; ev(M, 'extractionWarn', X.isle); }
  if (!X.arrived && t >= X.at) { X.arrived = true; ev(M, 'extractionArrive', X.isle); }
  const L = C.lavaRise;
  if (M.lavaRiseAt < 0 && t >= L.at - L.warnSec && !M.flags.lavaWarn) { M.flags.lavaWarn = true; ev(M, 'lavaWarn'); }
  if (M.lavaRiseAt < 0 && t >= L.at) { M.lavaRiseAt = t; ev(M, 'lavaRise'); }
  if (M.lavaRiseAt >= 0) M.lava = C.arena.lava + L.rise * clamp((t - M.lavaRiseAt) / L.riseSec);
  const crew = stealers(M), active = crew.filter((p) => p.life === LIFE.ALIVE || p.life === LIFE.DOWNED);
  if (!M.lastStand && crew.length > 1 && active.length === 1 && active[0].life === LIFE.ALIVE) { M.lastStand = true; ev(M, 'lastStand', active[0].seat); }
  const eggsLeft = M.eggs.some((e) => e.state === EGG.CARRIED || e.state === EGG.DROPPED || e.state === EGG.TOSSED);
  if (t >= len || active.length === 0 || !eggsLeft) {
    for (const e of M.eggs) if (e.state === EGG.CARRIED || e.state === EGG.DROPPED || e.state === EGG.TOSSED) { e.state = EGG.LOST; ev(M, 'eggLost', e.id); }
    const n = M.eggs.filter((e) => e.state === EGG.EXTRACTED).length;
    finish(M, n ? n + (n === 1 ? ' egg' : ' eggs') + ' extracted.' : 'No eggs escaped the caldera.');
  }
}

function finish(M, reason) {
  M.phase = PHASE.END; M.t = 0;
  const extracted = M.eggs.filter((e) => e.state === EGG.EXTRACTED).length;
  M.result = { stolen: M.stolen, extracted, reason, stealerTeam: M.stealerTeam, points: M.stolen * C.score.stolen + extracted * C.score.extracted, stealTimes: M.stealTimes.slice() };
  ev(M, 'roundEnd');
}

// ---------------- players ----------------
function stepPlayer(M, p, W) {
  const cmd = p.cmd, mv = p.mv, pressed = cmd.b & ~(p.prevB || 0);
  p.prevB = cmd.b;
  // Timers
  for (let i = 0; i < FX_COUNT; i++) {
    if (p.fx[i] > 0) {
      p.fx[i] = max(0, p.fx[i] - DT);
      if (p.fx[i] === 0) {
        if (i === FX.STUCK) p.imm[i] = C.glue.immunitySec;
        if (i === FX.BLIND) p.imm[i] = C.smoke.immunitySec;
        if (i === FX.ROOT) p.imm[i] = C.protector.snareNet.immunitySec;
      }
    }
    if (p.imm[i] > 0) p.imm[i] = max(0, p.imm[i] - DT);
  }
  for (const k in p.cd) if (p.cd[k] > 0) p.cd[k] = max(0, p.cd[k] - DT);
  if (p.actT > 0) { p.actT = max(0, p.actT - DT); if (p.actT === 0) p.act = 0; }

  if (p.life === LIFE.RESPAWNING) {
    p.respawn -= DT;
    if (p.respawn <= 0) { p.life = LIFE.ALIVE; spawn(M, p); ev(M, 'respawn', p.seat); }
    return;
  }
  if (p.life === LIFE.ELIMINATED || p.life === LIFE.ESCAPED) return;
  if (p.life === LIFE.DOWNED) {
    p.bleed -= DT;
    if (p.bleed <= 0) { eliminate(M, p, 'bleed'); return; }
  }

  const playing = M.phase === PHASE.HEIST || M.phase === PHASE.OVERTIME || M.phase === PHASE.ESCAPE;
  const mods = modsFor(p, M.phase, M.t, p.cd.slam <= 0);
  mods.faceAim = p.act === 2 || p.windup > 0;
  const e = stepMovement(mv, cmd, mods, W);
  quantizeMover(mv);
  if (e.jump) ev(M, 'jump', p.seat);
  if (e.land && e.landVy > 6) ev(M, 'land', p.seat, round(e.landVy));
  if (e.dash) ev(M, 'dash', p.seat);
  if (e.mantle) ev(M, 'mantle', p.seat);
  if (e.slamStart) { p.cd.slam = C.hunter.slamCd; p.act = 3; p.actT = 1; ev(M, 'slamStart', p.seat); }
  if (e.slamImpact) slamImpact(M, p, W);

  // Lava sea: falling in is always fatal.
  if (mv.y < M.lava - C.arena.killDepth) { lavaDeath(M, p); return; }
  if (!playing || mods.frozen) { p.inter.kind = 0; return; }

  const canAct = p.life === LIFE.ALIVE && mv.stagger <= 0 && mv.mantleT <= 0;
  p.weapon = clamp(cmd.w, 0, 2);
  if (canAct) {
    if (p.role === ROLE.STEALER) stealerActions(M, p, pressed, W);
    else if (p.role === ROLE.PROTECTOR) protectorActions(M, p, pressed, W);
    else hunterActions(M, p, pressed, W);
    if (pressed & BTN.PING) {
      const d = aimDir(cmd.yaw, cmd.pitch), o = eye(p);
      const h = raycast(W, o.x, o.y, o.z, d.x, d.y, d.z, 60);
      const t = h ? h.t : 30;
      ev(M, 'ping', p.seat, round((o.x + d.x * t) * 10), round((o.y + d.y * t) * 10), round((o.z + d.z * t) * 10));
    }
  }
  interact(M, p, canAct && !!(cmd.b & BTN.INTERACT));
}

const eye = (p) => ({ x: p.mv.x, y: p.mv.y + 1.6, z: p.mv.z });
export function muzzle(p, yaw = p.cmd.yaw) {
  const P = C.projectile;
  return { x: p.mv.x + cos(yaw) * P.muzzleRight, y: p.mv.y + P.muzzleUp, z: p.mv.z - sin(yaw) * P.muzzleRight };
}
// Direction from the muzzle toward what the camera crosshair points at.
export function aimFrom(W, p, cmd = p.cmd) {
  // Start the crosshair ray level with the player so walls behind the camera are ignored.
  const cam = cameraOrigin(p, cmd), d = aimDir(cmd.yaw, cmd.pitch), P = C.projectile, k = C.camera.distance;
  const sx = cam.x + d.x * k, sy = cam.y + d.y * k, sz = cam.z + d.z * k;
  const h = raycast(W, sx, sy, sz, d.x, d.y, d.z, P.aimDist);
  const t = h ? max(0.5, h.t) : P.aimDist;
  const target = { x: sx + d.x * t, y: sy + d.y * t, z: sz + d.z * t }, o = muzzle(p, cmd.yaw);
  const dx = target.x - o.x, dy = target.y - o.y, dz = target.z - o.z, l = hypot(dx, dy, dz) || 1;
  return { o, d: { x: dx / l, y: dy / l, z: dz / l } };
}
// Approximate camera position used for aiming (matches the client's spring arm without collision).
export function cameraOrigin(p, cmd) {
  const K = C.camera, d = aimDir(cmd.yaw, cmd.pitch), rx = cos(cmd.yaw), rz = -sin(cmd.yaw);
  return { x: p.mv.x - d.x * K.distance + rx * K.shoulder, y: p.mv.y + K.height - d.y * K.distance, z: p.mv.z - d.z * K.distance + rz * K.shoulder };
}

function stealerActions(M, p, pressed, W) {
  const fire = p.cmd.b & BTN.FIRE;
  if (fire) {
    const w = p.weapon;
    if (w === 0 && p.cd.glue <= 0) { p.cd.glue = C.glue.cooldown; launch(M, p, 'glue', W); }
    else if (w === 1 && p.cd.smoke <= 0) { p.cd.smoke = C.smoke.cooldown; launch(M, p, 'smoke', W); }
    else if (w === 2 && p.cd.gust <= 0) { p.cd.gust = C.gust.cooldown; gust(M, p, W); }
  }
  if ((pressed & BTN.TOSS) && p.egg >= 0) tossEgg(M, p);
}

function protectorActions(M, p, pressed, W) {
  if (p.windup > 0) {
    p.windup -= DT;
    if (p.windup <= 0) resolveTag(M, p, W);
  } else if ((p.cmd.b & BTN.FIRE) && p.cd.tag <= 0) {
    p.cd.tag = C.protector.tagCooldown; p.windup = C.protector.tagWindup; p.act = 1; p.actT = 0.45;
    ev(M, 'swing', p.seat);
  }
  const N = C.protector.snareNet;
  if (N.enabled && (pressed & BTN.NET) && p.cd.net <= 0) { p.cd.net = N.cooldown; launch(M, p, 'net', W); }
}

function hunterActions(M, p, pressed, W) {
  const H = C.hunter;
  if (p.reload > 0) { p.reload -= DT; if (p.reload <= 0) { p.ammo = H.blasterMag; p.reload = 0; } }
  if ((pressed & BTN.RELOAD) && p.ammo < H.blasterMag && p.reload <= 0) { p.reload = H.blasterReload; ev(M, 'reload', p.seat); }
  if ((p.cmd.b & BTN.FIRE) && p.cd.blaster <= 0 && p.ammo > 0 && p.reload <= 0) {
    p.cd.blaster = H.blasterInterval; p.ammo--;
    launch(M, p, 'ember', W);
    if (p.ammo === 0) { p.reload = H.blasterReload; ev(M, 'reload', p.seat); }
  }
  if ((pressed & BTN.CLAW) && p.cd.claw <= 0) {
    p.cd.claw = H.clawCd; p.act = 4; p.actT = 0.35;
    ev(M, 'claw', p.seat);
    const t = meleeTarget(M, p, H.clawRange, (q) => q.role === ROLE.STEALER && q.life === LIFE.ALIVE, W);
    if (t) damage(M, t, H.clawDmg, p, 'claw');
  }
}

// ---------------- weapons ----------------
const SPEC = {
  glue: () => ({ speed: C.glue.speed, g: C.glue.gravity }),
  smoke: () => ({ speed: C.smoke.speed, g: C.smoke.gravity }),
  ember: () => ({ speed: C.hunter.blasterSpeed, g: 0 }),
  net: () => ({ speed: C.protector.snareNet.speed, g: 4 }),
};
const TYPE_ID = { glue: 0, smoke: 1, ember: 2, net: 3 };
export const PROJ_TYPES = ['glue', 'smoke', 'ember', 'net'];

function launch(M, p, type, W) {
  const { o, d } = aimFrom(W, p);
  const s = SPEC[type]();
  // Arcing guns get a little loft so the arc lands near the crosshair at mid range.
  const loft = s.g ? clamp(0.5 * s.g * 18 / (s.speed * s.speed), 0, 0.25) : 0;
  const l = hypot(d.x, d.y + loft, d.z);
  const q = { id: M.nextId++, type, x: o.x, y: o.y, z: o.z, vx: (d.x / l) * s.speed, vy: ((d.y + loft) / l) * s.speed, vz: (d.z / l) * s.speed, g: s.g, owner: p.seat, life: 0, team: p.team, sx: o.x, sz: o.z };
  M.proj.push(q);
  p.act = 2; p.actT = 0.3;
  ev(M, 'fire', p.seat, TYPE_ID[type]);
  // Lag compensation: fast-forward by half the shooter's round trip (≤ 100 ms).
  const ahead = min(C.net.maxRewind / 2, (p.rtt || 0) / 2000);
  if (ahead > 0) moveProjectile(M, q, ahead, W);
}

function stepProjectiles(M, W) {
  for (const q of M.proj) moveProjectile(M, q, DT, W);
  M.proj = M.proj.filter((q) => !q.dead);
  for (const c of M.clouds) c.t += DT;
  M.clouds = M.clouds.filter((c) => c.t < C.smoke.cloudSec);
  for (const g of M.puddles) g.t += DT;
  M.puddles = M.puddles.filter((g) => g.t < C.glue.puddleSec);
}

function moveProjectile(M, q, dt, W) {
  if (q.dead) return;
  const steps = Math.max(1, Math.ceil((hypot(q.vx, q.vy, q.vz) * dt) / 0.4)), h = dt / steps;
  for (let i = 0; i < steps && !q.dead; i++) {
    q.vy -= q.g * h;
    const sp = hypot(q.vx, q.vy, q.vz), dx = q.vx / sp, dy = q.vy / sp, dz = q.vz / sp, L = sp * h;
    // Players first (direct hits), then the world.
    const victim = sweepPlayers(M, q, dx, dy, dz, L);
    const hit = raycast(W, q.x, q.y, q.z, dx, dy, dz, L);
    if (victim && (!hit || victim.t <= hit.t)) {
      q.x += dx * victim.t; q.y += dy * victim.t; q.z += dz * victim.t;
      impact(M, q, victim.p, 0, 1, 0, W);
    } else if (hit) {
      q.x += dx * hit.t; q.y += dy * hit.t; q.z += dz * hit.t;
      impact(M, q, null, hit.nx, hit.ny, hit.nz, W);
    } else { q.x += dx * L; q.y += dy * L; q.z += dz * L; }
    if (!q.dead && (q.y < M.lava - 1 || (q.life += h) > C.projectile.maxLife)) {
      if (q.type === 'glue' || q.type === 'smoke') impact(M, q, null, 0, 1, 0, W); else q.dead = true;
    }
  }
}

// Closest player capsule crossed by the projectile segment this substep.
function sweepPlayers(M, q, dx, dy, dz, L) {
  let best = null;
  for (const p of M.players) {
    if (p.seat === q.owner || p.team === q.team || !targetable(p)) continue;
    if ((q.type === 'glue' || q.type === 'smoke') && p.mv.dashT > 0) continue; // dash dodges glue/smoke
    if (q.type === 'ember' && p.role !== ROLE.STEALER) continue;
    const r = C.projectile.hitRadius + C.move.radius;
    // Segment vs vertical capsule axis: test closest approach in 3D on a few samples.
    for (let s = 0; s <= 4; s++) {
      const t = (L * s) / 4, x = q.x + dx * t, y = q.y + dy * t, z = q.z + dz * t;
      const cy = clamp(y, p.mv.y + 0.3, p.mv.y + C.move.height - 0.3);
      if (hypot(x - p.mv.x, y - cy, z - p.mv.z) <= r && (!best || t < best.t)) { best = { p, t }; break; }
    }
  }
  return best;
}
const targetable = (p) => (p.life === LIFE.ALIVE || p.life === LIFE.DOWNED) && p.fx[FX.PROTECT] <= 0;

function impact(M, q, direct, nx, ny, nz, W) {
  q.dead = true;
  const owner = M.players.find((p) => p.seat === q.owner);
  const P2 = M.phase === PHASE.ESCAPE;
  ev(M, 'impact', TYPE_ID[q.type], round(q.x * 10), round(q.y * 10), round(q.z * 10), round(nx * 100), round(ny * 100), round(nz * 100));
  if (q.type === 'glue') {
    let any = false;
    for (const p of M.players) {
      if (p.team === q.team || !targetable(p) || p.life !== LIFE.ALIVE || p.mv.dashT > 0) continue;
      const d = hypot(p.mv.x - q.x, p.mv.y + 0.9 - q.y, p.mv.z - q.z);
      if (p === direct || d <= C.glue.splash + 0.5) {
        any = true;
        if (applyFx(M, p, FX.STUCK, P2 ? C.glue.stuckSecP2 : C.glue.stuckSecP1, owner)) { owner && owner.stats.hit++; }
      }
    }
    if (!any) {
      const gy = groundHeight(W, q.x, q.z, q.y + 0.5);
      if (gy > M.lava && abs(gy - q.y) < 1.2) M.puddles.push({ x: q.x, y: gy, z: q.z, t: 0 });
    }
  } else if (q.type === 'smoke') {
    M.clouds.push({ x: q.x, y: q.y, z: q.z, t: 0 });
    if (direct && direct.life === LIFE.ALIVE) {
      if (applyFx(M, direct, FX.BLIND, P2 ? C.smoke.blindSecP2 : C.smoke.blindSecP1, owner)) owner && owner.stats.hit++;
    }
  } else if (q.type === 'ember') {
    for (const p of M.players) {
      if (p.role !== ROLE.STEALER || !targetable(p) || p.life !== LIFE.ALIVE) continue;
      const d = hypot(p.mv.x - q.x, p.mv.y + 0.9 - q.y, p.mv.z - q.z);
      if (p === direct) damage(M, p, C.hunter.blasterDmg, owner, 'ember');
      else if (d < C.hunter.blasterSplash + 0.5) damage(M, p, round(C.hunter.blasterDmg * 0.5), owner, 'ember');
    }
  } else if (q.type === 'net' && direct && direct.role === ROLE.STEALER) {
    applyFx(M, direct, FX.ROOT, C.protector.snareNet.rootSec, owner);
  }
}

// Returns true when applied. Same effect never stacks; immunity blocks it.
export function applyFx(M, p, fx, dur, source) {
  if (p.imm[fx] > 0 || p.fx[fx] > 0) { ev(M, 'immune', p.seat, fx); return false; }
  p.fx[fx] = dur;
  if (fx === FX.STUCK) { p.mv.dashT = 0; p.mv.vx *= 0.2; p.mv.vz *= 0.2; }
  ev(M, 'fx', p.seat, fx, source ? source.seat : -1);
  return true;
}

function gust(M, p, W) {
  const G = C.gust, { o, d } = aimFrom(W, p), half = (G.coneDeg / 2) * DEG;
  p.act = 2; p.actT = 0.3;
  ev(M, 'fire', p.seat, 9);
  const vy = sqrt(2 * RISE_G * G.knockUp), T = vy / RISE_G + sqrt((2 * G.knockUp) / FALL_G), vh = G.knockback / T;
  const rew = rewindTicks(p);
  for (const q of M.players) {
    if (q.team === p.team || !targetable(q) || q.life !== LIFE.ALIVE) continue;
    const pos = past(q, rew);
    const tx = pos.x - o.x, ty = pos.y + 0.9 - o.y, tz = pos.z - o.z, l = hypot(tx, ty, tz);
    if (l > G.range + C.move.radius || l < 1e-3) continue;
    const cosA = (tx * d.x + ty * d.y + tz * d.z) / l;
    if (cosA < cos(half) && l > 1.2) continue;
    if (!clearLine(W, o, { x: pos.x, y: pos.y + 0.9, z: pos.z })) continue;
    const hl = hypot(tx, tz) || 1;
    knock(q, (tx / hl) * vh, vy, (tz / hl) * vh, G.staggerSec);
    p.stats.hit++;
    ev(M, 'gusted', q.seat, p.seat);
  }
}
function knock(q, vx, vy, vz, stagger) {
  const m = q.mv;
  m.vx = vx; m.vz = vz; m.vy = max(m.vy, vy); m.grounded = false; m.knocked = true; m.dashT = 0; m.mantleT = 0; m.slam = 0;
  m.stagger = max(m.stagger, stagger);
  q.windup = 0;
}

function slamImpact(M, p, W) {
  const H = C.hunter;
  ev(M, 'slam', p.seat, round(p.mv.x * 10), round(p.mv.y * 10), round(p.mv.z * 10));
  const vy = sqrt(2 * RISE_G * 1.5), T = vy / RISE_G + sqrt(3 / FALL_G), vh = H.slamKnockback / T;
  for (const q of M.players) {
    if (q.role !== ROLE.STEALER || !targetable(q) || q.life !== LIFE.ALIVE) continue;
    const dx = q.mv.x - p.mv.x, dz = q.mv.z - p.mv.z, d = hypot(dx, dz);
    if (d > H.slamRadius || abs(q.mv.y - p.mv.y) > 2.5) continue;
    if (!damage(M, q, H.slamDmg, p, 'slam')) continue;
    if (q.life === LIFE.ALIVE) knock(q, (dx / (d || 1)) * vh, vy, (dz / (d || 1)) * vh, 0.5);
  }
}

function rewindTicks(p) {
  if (p.bot) return 0;
  const s = min(C.net.maxRewind, C.net.interpDelay + (p.rtt || 0) / 2000);
  return min(HIST - 1, round(s * C.net.tickHz));
}
function record(p, tick) {
  const i = (tick % HIST) * 3;
  p.hist[i] = p.mv.x; p.hist[i + 1] = p.mv.y; p.hist[i + 2] = p.mv.z;
}
let TICK_REF = 0;
function past(q, ticks) {
  if (!ticks) return q.mv;
  const i = (((TICK_REF - ticks) % HIST + HIST) % HIST) * 3;
  return { x: q.hist[i], y: q.hist[i + 1], z: q.hist[i + 2] };
}

function meleeTarget(M, p, range, ok, W) {
  TICK_REF = M.tick;
  const rew = rewindTicks(p), yaw = p.cmd.yaw, fx = -sin(yaw), fz = -cos(yaw);
  let best = null, bd = 1e9;
  for (const q of M.players) {
    if (q === p || !ok(q) || !targetable(q)) continue;
    const pos = past(q, rew), dx = pos.x - p.mv.x, dz = pos.z - p.mv.z, d = hypot(dx, dz);
    if (d > range + C.move.radius || abs(pos.y - p.mv.y) > 1.6) continue;
    const facing = d < 0.6 ? 1 : (dx * fx + dz * fz) / d;
    if (facing < cos((C.protector.tagArcDeg / 2) * DEG)) continue;
    if (!clearLine(W, { x: p.mv.x, y: p.mv.y + 1, z: p.mv.z }, { x: pos.x, y: pos.y + 1, z: pos.z })) continue;
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

function resolveTag(M, p, W) {
  const range = p.fx[FX.STUCK] > 0 ? C.glue.stuckTagRange : C.protector.tagRange;
  const t = meleeTarget(M, p, range, (q) => q.role === ROLE.STEALER && q.life === LIFE.ALIVE, W);
  if (!t) { ev(M, 'whiff', p.seat); return; }
  p.stats.bust++;
  ev(M, 'bust', t.seat, p.seat);
  bust(M, t);
}
function bust(M, p) {
  if (p.egg >= 0) flyBack(M, M.eggs[p.egg]);
  p.egg = -1;
  p.life = LIFE.RESPAWNING; p.respawn = C.stealer.bustRespawnSec; p.inter.kind = 0;
}

// HP damage (Phase 2 Stealers). Returns true if it landed.
export function damage(M, p, amount, src, kind) {
  if (p.role !== ROLE.STEALER || p.life !== LIFE.ALIVE || M.phase !== PHASE.ESCAPE) return false;
  if (p.fx[FX.PROTECT] > 0) return false;
  if (p.zone) { ev(M, 'safe', p.seat); return false; }
  p.hp = max(0, p.hp - amount);
  if (src) { src.stats.damage += amount; p.lastAttacker = src.seat; }
  if (kind !== 'lava' || M.tick % 20 === 0) ev(M, 'dmg', p.seat, max(1, round(kind === 'lava' ? amount * 20 : amount)), src ? src.seat : -1, kind === 'lava' ? 1 : 0);
  if (p.hp <= 0) down(M, p, src);
  return true;
}
function down(M, p, src) {
  if (src) src.stats.down++;
  dropEgg(M, p);
  const others = stealers(M).filter((q) => q !== p && q.life === LIFE.ALIVE);
  if (!others.length) { eliminate(M, p, 'down', src); for (const q of stealers(M)) if (q.life === LIFE.DOWNED) eliminate(M, q, 'bleed'); return; }
  p.life = LIFE.DOWNED; p.bleed = C.down.bleedOutSec; p.inter.kind = 0;
  p.mv.dashT = 0; p.fx[FX.STUCK] = 0; p.fx[FX.ROOT] = 0;
  ev(M, 'down', p.seat, src ? src.seat : -1);
}
function eliminate(M, p, why, src) {
  dropEgg(M, p);
  p.life = LIFE.ELIMINATED; p.inter.kind = 0;
  ev(M, 'elim', p.seat, src ? src.seat : -1);
  const left = stealers(M).filter((q) => q.life === LIFE.ALIVE);
  if (!left.length) for (const q of stealers(M)) if (q.life === LIFE.DOWNED) { q.life = LIFE.ELIMINATED; ev(M, 'elim', q.seat, -1); }
  void why;
}

function lavaDeath(M, p) {
  ev(M, 'lava', p.seat, round(p.mv.x * 10), round(M.lava * 10), round(p.mv.z * 10));
  const P2 = M.phase === PHASE.ESCAPE || M.phase === PHASE.END;
  if (p.role === ROLE.STEALER) {
    if (!P2) { bust(M, p); return; }
    if (p.egg >= 0) { const e = M.eggs[p.egg]; e.state = EGG.LOST; e.carrier = -1; ev(M, 'eggLost', e.id); p.egg = -1; }
    if (p.lastAttacker >= 0) { const a = M.players.find((q) => q.seat === p.lastAttacker); a && a.stats.down++; }
    eliminate(M, p, 'lava');
    p.mv.vx = p.mv.vz = 0;
  } else {
    p.life = LIFE.RESPAWNING;
    p.respawn = p.role === ROLE.HUNTER ? C.hunter.lavaRespawnSec : C.protector.lavaRespawnSec;
    p.windup = 0;
  }
}

// ---------------- eggs ----------------
function dropEgg(M, p) {
  if (p.egg < 0) return;
  const e = M.eggs[p.egg];
  p.egg = -1;
  e.state = EGG.TOSSED; e.carrier = -1; e.thrower = -1; e.t = 0;
  e.x = p.mv.x; e.y = p.mv.y + 1; e.z = p.mv.z; e.vx = p.mv.vx * 0.3; e.vy = 2; e.vz = p.mv.vz * 0.3;
  ev(M, 'drop', e.id, p.seat);
}
function tossEgg(M, p) {
  const e = M.eggs[p.egg], d = aimDir(p.cmd.yaw, clamp(p.cmd.pitch + 0.35, 0.2, 1.0));
  const speed = sqrt(C.egg.tossRange * 12);
  p.egg = -1;
  Object.assign(e, { state: EGG.TOSSED, carrier: -1, thrower: p.seat, t: 0, x: p.mv.x, y: p.mv.y + 1.4, z: p.mv.z, vx: d.x * speed + p.mv.vx * 0.3, vy: d.y * speed, vz: d.z * speed + p.mv.vz * 0.3 });
  p.act = 2; p.actT = 0.3;
  ev(M, 'toss', e.id, p.seat);
}
function flyBack(M, e, instant = false) {
  const spot = M.layout.eggSpots[e.id];
  e.carrier = -1;
  if (instant || M.phase === PHASE.ESCAPE) { Object.assign(e, { state: EGG.NEST, x: spot.x, y: spot.y, z: spot.z }); return; }
  Object.assign(e, { state: EGG.FLYBACK, t: 0, fx: e.x, fy: e.y, fz: e.z });
  ev(M, 'flyback', e.id);
}

function stepEggs(M, W) {
  const P1 = M.phase === PHASE.HEIST || M.phase === PHASE.OVERTIME, A = M.layout;
  for (const e of M.eggs) {
    if (e.state === EGG.CARRIED) {
      const p = M.players.find((q) => q.seat === e.carrier);
      if (!p || p.egg !== e.id) { e.state = EGG.TOSSED; e.vx = e.vz = 0; e.vy = 0; continue; }
      e.x = p.mv.x; e.y = p.mv.y + 1.1; e.z = p.mv.z;
      // Phase 1 delivery: walk into any vault circle.
      if (P1) {
        for (const v of A.vaults) {
          if (hypot(e.x - v.x, e.z - v.z) <= v.circleR && abs(p.mv.y - C.arena.ground) < 1) {
            const n = M.eggs.filter((q) => q.state === EGG.VAULT && q.vault === v.id).length;
            const a = (n / 4) * PI * 2;
            Object.assign(e, { state: EGG.VAULT, vault: v.id, carrier: -1, x: v.x + cos(a) * 0.6, y: C.arena.ground + 0.9, z: v.z + sin(a) * 0.6 });
            p.egg = -1; p.stats.steal++;
            M.score[M.stealerTeam] += C.score.stolen; M.stealTimes.push(M.t);
            ev(M, 'deposit', e.id, p.seat, v.id);
            break;
          }
        }
      }
    } else if (e.state === EGG.TOSSED) {
      e.t += DT;
      const dy = (e.vy - 6 * DT) * DT;
      e.vy -= 12 * DT;
      const hit = raycast(W, e.x, e.y, e.z, e.vx * DT, dy, e.vz * DT, 1);
      const travel = hit ? max(0, hit.t - .001) : 1;
      e.x += e.vx * DT * travel;
      e.y += dy * travel;
      e.z += e.vz * DT * travel;
      if (hit && hit.ny < .5) {
        // Glancing impacts retain tangential momentum. Only the velocity
        // along the surface normal rebounds, with 30% restitution.
        const normal = e.vx * hit.nx + e.vy * hit.ny + e.vz * hit.nz;
        e.vx -= 1.3 * normal * hit.nx;
        e.vy -= 1.3 * normal * hit.ny;
        e.vz -= 1.3 * normal * hit.nz;
      }
      const g = groundHeight(W, e.x, e.z, e.y + 0.05);
      if (e.vy <= 0 && e.y <= g + 0.3) { e.y = g + 0.3; e.state = EGG.DROPPED; e.t = 0; e.prog = 0; ev(M, 'eggLand', e.id); }
      if (e.y < M.lava - 0.5) {
        if (P1) flyBack(M, e); else { e.state = EGG.LOST; ev(M, 'eggLost', e.id); }
        continue;
      }
      // Catch: a stealer teammate (not the thrower straight away) or a defender intercept.
      for (const p of M.players) {
        if (p.life !== LIFE.ALIVE || (p.seat === e.thrower && e.t < 0.4)) continue;
        if (hypot(p.mv.x - e.x, p.mv.y + 1 - e.y, p.mv.z - e.z) > C.egg.catchRange) continue;
        if (p.role === ROLE.STEALER && p.egg < 0) { grabEgg(M, p, e); ev(M, 'catch', e.id, p.seat); break; }
        if (P1 && p.role === ROLE.PROTECTOR) { flyBack(M, e); ev(M, 'intercept', e.id, p.seat); break; }
      }
    } else if (e.state === EGG.DROPPED) {
      if (P1) for (const p of M.players) {
        if (p.role === ROLE.PROTECTOR && p.life === LIFE.ALIVE && hypot(p.mv.x - e.x, p.mv.z - e.z) < C.egg.catchRange && abs(p.mv.y + 0.3 - e.y) < 1.5) { flyBack(M, e); ev(M, 'recover', e.id, p.seat); break; }
      }
    } else if (e.state === EGG.FLYBACK) {
      e.t += DT;
      const k = clamp(e.t / C.egg.flyBackSec), spot = A.eggSpots[e.id];
      e.x = e.fx + (spot.x - e.fx) * k; e.z = e.fz + (spot.z - e.fz) * k;
      e.y = e.fy + (spot.y - e.fy) * k + sin(k * PI) * 9;
      if (k >= 1) { e.state = EGG.NEST; e.x = spot.x; e.y = spot.y; e.z = spot.z; ev(M, 'eggHome', e.id); }
    }
  }
}
function grabEgg(M, p, e) {
  e.state = EGG.CARRIED; e.carrier = p.seat; e.prog = 0; p.egg = e.id;
}

// Hold-to-interact: pick up (nest/dropped), revive, execute, secure, extract (auto).
function interact(M, p, holding) {
  const I = p.inter, P1 = M.phase === PHASE.HEIST || M.phase === PHASE.OVERTIME, P2 = M.phase === PHASE.ESCAPE;
  let kind = 0, target = -1, need = 0, inZone = p.zone;
  if (p.life === LIFE.ALIVE && holding) {
    const near = (x, y, z, r) => hypot(p.mv.x - x, p.mv.z - z) <= r && abs(p.mv.y + 0.5 - y) < 1.8;
    if (p.role === ROLE.STEALER) {
      if (p.egg < 0) {
        for (const e of M.eggs) {
          if (P1 && e.state === EGG.NEST && near(e.x, e.y, e.z, C.egg.interactRange)) { kind = 1; target = e.id; need = C.egg.pickupSec; break; }
          if (e.state === EGG.DROPPED && near(e.x, e.y, e.z, C.egg.interactRange)) { kind = 2; target = e.id; need = C.egg.dropPickupSec; break; }
        }
      }
      if (!kind && P2) for (const q of M.players) {
        if (q.role === ROLE.STEALER && q.life === LIFE.DOWNED && near(q.mv.x, q.mv.y + 0.5, q.mv.z, C.down.reviveRange)) {
          kind = 3; target = q.seat; need = inZone || q.zone ? C.down.reviveSecInZone : C.down.reviveSec; break;
        }
      }
    } else if (p.role === ROLE.HUNTER && P2) {
      for (const q of M.players) {
        if (q.role === ROLE.STEALER && q.life === LIFE.DOWNED && near(q.mv.x, q.mv.y + 0.5, q.mv.z, 1.6)) { kind = 4; target = q.seat; need = C.hunter.executeSec; break; }
      }
      if (!kind) for (const e of M.eggs) {
        if (e.state === EGG.DROPPED && near(e.x, e.y, e.z, 1.6)) { kind = 5; target = e.id; need = C.egg.secureSec; break; }
      }
    }
  }
  if (kind && (I.kind !== kind || I.target !== target)) { I.kind = kind; I.target = target; I.t = 0; }
  if (!kind) { I.kind = 0; I.target = -1; I.t = 0; }
  else {
    I.t += DT; I.need = need;
    if (I.t >= need) {
      I.kind = 0;
      if (kind === 1 || kind === 2) {
        const e = M.eggs[target];
        if (e.state === EGG.NEST || e.state === EGG.DROPPED) {
          grabEgg(M, p, e);
          ev(M, 'pickup', e.id, p.seat, kind);
          if (kind === 1) { p.fx[FX.REVEAL] = C.egg.alarmRevealSec; ev(M, 'alarm', p.seat); }
        }
      } else if (kind === 3) {
        const q = M.players.find((x) => x.seat === target);
        if (q && q.life === LIFE.DOWNED) { q.life = LIFE.ALIVE; q.hp = C.down.reviveHp; p.stats.revive++; ev(M, 'revive', q.seat, p.seat); }
      } else if (kind === 4) {
        const q = M.players.find((x) => x.seat === target);
        if (q && q.life === LIFE.DOWNED) { p.stats.execute++; ev(M, 'execute', q.seat, p.seat); eliminate(M, q, 'execute', p); }
      } else if (kind === 5) {
        const e = M.eggs[target];
        if (e.state === EGG.DROPPED) { e.state = EGG.SECURED; p.stats.secure++; ev(M, 'secure', e.id, p.seat); }
      }
    }
  }
  // Extraction is automatic: stand in the beam.
  const X = M.extraction;
  if (P2 && X && X.arrived && p.role === ROLE.STEALER && p.life === LIFE.ALIVE && hypot(p.mv.x - X.x, p.mv.z - X.z) <= C.extraction.radius && p.mv.y > C.arena.ground - 0.5) {
    p.extractT += DT;
    if (p.extractT >= C.egg.extractSec) {
      if (p.egg >= 0) {
        const e = M.eggs[p.egg];
        e.state = EGG.EXTRACTED; e.carrier = -1; p.egg = -1; p.stats.extract++;
        M.score[M.stealerTeam] += C.score.extracted;
        ev(M, 'extract', e.id, p.seat);
      }
      p.life = LIFE.ESCAPED; ev(M, 'escaped', p.seat);
    }
  } else p.extractT = 0;
}

// ---------------- hazards and zones ----------------
function stepHazards(M, W) {
  const P2 = M.phase === PHASE.ESCAPE, active = M.phase === PHASE.HEIST || M.phase === PHASE.OVERTIME || P2;
  for (const p of M.players) {
    p.zone = false;
    if (P2) for (const z of M.zones) if ((z.state === 1 || z.state === 2) && hypot(p.mv.x - z.x, p.mv.z - z.z) <= z.r) p.zone = true;
    if (P2 && p.role === ROLE.STEALER && p.life === LIFE.ALIVE) {
      if (p.zone) p.hp = min(C.stealer.hp, p.hp + C.zones.healPerSec * DT);
      if (p.mv.y < M.lava && M.lavaRiseAt >= 0) damage(M, p, C.lavaRise.dps * DT, null, 'lava');
    }
    // Goo puddles slow defenders while inside (+0.5 s).
    if (active && p.role !== ROLE.STEALER) for (const g of M.puddles) {
      if (hypot(p.mv.x - g.x, p.mv.z - g.z) <= C.glue.puddleRadius + C.move.radius && abs(p.mv.y - g.y) < 0.6) p.fx[FX.SLOW] = max(p.fx[FX.SLOW], C.glue.slowLinger);
    }
  }
  if (!active) return;
  const G = C.geyser;
  for (const g of M.geysers) {
    const tm = (M.tick * DT + g.phase) % G.period, cycle = Math.floor((M.tick * DT + g.phase) / G.period);
    if (tm >= G.period - G.telegraph && !g.warned) { g.warned = true; ev(M, 'geyserWarn', M.geysers.indexOf(g)); }
    if (tm < G.period - G.telegraph) g.warned = false;
    if (tm < DT * 1.5 && g.fired !== cycle && M.tick > 2) {
      g.fired = cycle;
      ev(M, 'geyser', M.geysers.indexOf(g));
      for (const p of M.players) {
        if (p.life !== LIFE.ALIVE && p.life !== LIFE.DOWNED) continue;
        if (hypot(p.mv.x - g.x, p.mv.z - g.z) > G.radius || abs(p.mv.y - g.y) > 2) continue;
        knock(p, p.mv.vx * 0.3, G.launchVy, p.mv.vz * 0.3, 0.3);
        if (P2 && p.role === ROLE.STEALER) damage(M, p, G.damage, null, 'geyser');
      }
    }
  }
}

// ---------------- snapshot packing ----------------
const LIFE_RESPAWN_MS = (p) => round(max(p.respawn, p.bleed) * 1000);
export function packFrame(p) {
  const m = p.mv;
  let flags = 0;
  if (m.grounded) flags |= 1;
  if (m.sprinting) flags |= 2;
  if (m.dashT > 0) flags |= 4;
  if (m.mantleT > 0) flags |= 8;
  if (m.stagger > 0) flags |= 16;
  if (p.zone) flags |= 32;
  if (p.fx[FX.PROTECT] > 0) flags |= 64;
  if (p.reload > 0) flags |= 128;
  if (m.knocked) flags |= 256;
  if (m.slam) flags |= 512;
  if (p.fx[FX.REVEAL] > 0) flags |= 1024;
  if (p.bot) flags |= 2048;
  let fx = 0;
  if (p.fx[FX.STUCK] > 0) fx |= 1;
  if (p.fx[FX.BLIND] > 0) fx |= 2;
  if (p.fx[FX.SLOW] > 0) fx |= 4;
  if (p.fx[FX.ROOT] > 0) fx |= 8;
  if (p.imm[FX.STUCK] > 0) fx |= 16;
  if (p.imm[FX.BLIND] > 0) fx |= 32;
  return [
    round(m.x * 100), round(m.y * 100), round(m.z * 100), round(m.vx * 100), round(m.vy * 100), round(m.vz * 100),
    round(m.facing * 1000), round(p.cmd.yaw * 1000), round(p.cmd.pitch * 1000), flags, p.life, p.role, round(p.hp),
    p.weapon, p.act, p.inter.kind, round(p.inter.kind ? (p.inter.t / (p.inter.need || 1)) * 100 : p.extractT ? (p.extractT / C.egg.extractSec) * 100 : 0),
    p.egg, LIFE_RESPAWN_MS(p), fx, round(p.fx[FX.STUCK] * 10),
  ];
}
export const FRAME_LEN = 21;
export function packPrivate(p) {
  return [
    ...packMover(p.mv),
    ...['glue', 'smoke', 'gust', 'tag', 'claw', 'blaster', 'slam', 'net'].map((k) => round(p.cd[k] * 1000)),
    p.ammo, round(p.reload * 1000),
    ...Array.from(p.fx, (v) => round(v * 1000)), ...Array.from(p.imm, (v) => round(v * 1000)),
  ];
}
export function packMatch(M) {
  return {
    ph: M.phase, t: round(M.t * 1000), len: round(phaseLength(M) * 1000), rd: M.round, sd: +M.suddenDeath, st: M.stealerTeam === 'A' ? 0 : 1,
    sc: [M.score.A, M.score.B], tick: M.tick,
    eg: M.eggs.map((e) => [e.state, round(e.x * 100), round(e.y * 100), round(e.z * 100), e.carrier, e.vault, round((e.state === EGG.FLYBACK ? e.t / C.egg.flyBackSec : 0) * 100)]),
    pr: M.proj.map((q) => [q.id, TYPE_ID[q.type], round(q.x * 100), round(q.y * 100), round(q.z * 100), round(q.vx * 100), round(q.vy * 100), round(q.vz * 100), q.owner]),
    cl: M.clouds.map((c) => [round(c.x * 100), round(c.y * 100), round(c.z * 100), round(c.t * 1000)]),
    pd: M.puddles.map((g) => [round(g.x * 100), round(g.y * 100), round(g.z * 100), round(g.t * 1000)]),
    zn: M.zones.map((z) => [z.kind, z.idx, z.opensAt, z.closesAt, z.state]),
    ex: M.extraction ? [M.extraction.isle, M.extraction.at] : null,
    lv: round(M.lava * 100),
    st2: M.stolen,
  };
}
export function statsOf(M) { return M.players.map((p) => ({ seat: p.seat, ...p.stats })); }
export { TYPE_ID };

// Test hook (solo rooms created with ?debug=1 only): jump phases, place the player, apply effects.
export function debugOp(M, seat, o) {
  const p = M.players.find((q) => q.seat === seat);
  if (!p) return;
  if (o.op === 'phase') {
    if (o.ph === PHASE.ERUPTION || o.ph === PHASE.ESCAPE) {
      M.eggs.forEach((e, i) => { if (i < (o.eggs ?? 3)) { e.state = EGG.VAULT; e.vault = i % 4; } });
      M.stolen = M.eggs.filter((e) => e.state === EGG.VAULT).length;
      setPhase(M, PHASE.ERUPTION);
      if (o.ph === PHASE.ESCAPE) setPhase(M, PHASE.ESCAPE);
    } else setPhase(M, o.ph);
  }
  if (o.op === 'time' && Number.isFinite(o.t)) M.t = o.t;
  if (o.op === 'hold') M.hold = o.on ? M.t : null;
  if (o.op === 'pos') { Object.assign(p.mv, { x: o.x, y: o.y, z: o.z, vx: 0, vy: 0, vz: 0 }); if (Number.isFinite(o.f)) p.mv.facing = o.f; }
  if (o.op === 'fx') { p.fx[o.fx] = o.dur; }
  if (o.op === 'hp') p.hp = o.hp;
  if (o.op === 'role' && o.role >= 0 && o.role <= 2) p.role = o.role;
  if (o.op === 'stickAll') for (const q of M.players) if (q.team !== p.team) applyFx(M, q, o.fx ?? FX.STUCK, o.dur ?? 10, p);
  if (o.op === 'egg') { const e = M.eggs.find((q) => q.state === EGG.NEST || q.state === EGG.VAULT); if (e) grabEgg(M, p, e); }
  if (o.op === 'others') for (const q of M.players) if (q !== p && Number.isFinite(o.x) && (!o.enemies || q.team !== p.team)) { const k = M.players.indexOf(q); Object.assign(q.mv, { x: o.x + Math.cos(k) * 3, y: o.y, z: o.z + Math.sin(k) * 3 }); }
}
