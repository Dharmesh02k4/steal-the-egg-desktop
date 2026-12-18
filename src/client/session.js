// Client session: transport (existing connectRoom / localRoom), snapshot decoding,
// own-player prediction + reconciliation, remote interpolation.
import { CONFIG, DT } from '../shared/game.config.ts';
import { playbackTick } from './playback.js';
import { connectRoom, localRoom, randomID } from '../engine/transport.js';
import { newMover, stepMovement, unpackMover, copyMover, quantizeMover, MOVER_KEYS } from '../shared/movement.js';
import { modsFor, FRAME_LEN, PROJ_TYPES } from '../shared/match.js';
import { quantize, packCmd, emptyCmd, FX_COUNT, PHASE, LIFE } from '../shared/protocol.js';
import { mix, wrap, clamp } from '../shared/math.js';

const CD_KEYS = ['glue', 'smoke', 'gust', 'tag', 'claw', 'blaster', 'slam', 'net'];

export function openSession({ mode, code, name, look, create, arenaId, teamSize, onMessage, onStatus, onFail }) {
  const S = {
    mode, code: code || randomID(6), name, create, slot: -1, me: -1, table: null, epoch: null, phase: 'joining',
    latency: 0, snaps: [], serverTick: 0, tickEst: 0, view: null, private: null, ack: 0,
    pred: { mv: newMover(), prev: newMover(), pending: [], seq: 0, acc: 0, err: { x: 0, y: 0, z: 0 }, sendBuf: [], ready: false },
    lost: false, started: false,
  };
  const start = { code: S.code, create: !!create, name, look, arenaId, teamSize, solo: mode === 'solo', debug: mode === 'solo' && /[?&]debug=1/.test(location.search) };
  const handle = (m) => {
    if (m.k === 'welcome') { S.slot = m.seat; S.lost = false; }
    else if (m.k === 'pong') S.latency = clamp(Date.now() - m.t, 0, 9999);
    else if (m.k === 'lobby') { S.table = m; S.phase = m.phase; }
    else if (m.k === 'state') applyState(S, m);
    onMessage?.(m);
  };
  S.link = mode === 'solo'
    ? localRoom(start, handle, (why) => onFail?.(why))
    : connectRoom(start, handle, (kind, value) => { if (kind === 'lost') S.lost = true; onStatus?.(kind, value); }, (why) => onFail?.(why));
  S.heartbeat = mode === 'solo' ? setInterval(() => S.link.send({ k: 'ping', t: Date.now() }), 1600) : null;
  S.send = (m) => S.link.send(m);
  S.close = (voluntary = true) => { clearInterval(S.heartbeat); S.link.stop(voluntary); };
  return S;
}

// ---------- decoding ----------
function decodeMatch(m) {
  const eggs = m.eg.map((e, id) => ({ id, state: e[0], x: e[1] / 100, y: e[2] / 100, z: e[3] / 100, carrier: e[4], vault: e[5], prog: e[6] / 100 }));
  return {
    phase: m.ph, t: m.t / 1000, len: m.len / 1000, round: m.rd, suddenDeath: !!m.sd, stealerTeam: m.st ? 'B' : 'A', score: { A: m.sc[0], B: m.sc[1] }, tick: m.tick,
    eggs,
    proj: m.pr.map((q) => ({ id: q[0], type: q[1], x: q[2] / 100, y: q[3] / 100, z: q[4] / 100, vx: q[5] / 100, vy: q[6] / 100, vz: q[7] / 100, owner: q[8] })),
    clouds: m.cl.map((c) => ({ x: c[0] / 100, y: c[1] / 100, z: c[2] / 100, t: c[3] / 1000 })),
    puddles: m.pd.map((g) => ({ x: g[0] / 100, y: g[1] / 100, z: g[2] / 100, t: g[3] / 1000 })),
    zones: m.zn.map((z) => ({ kind: z[0], idx: z[1], opensAt: z[2], closesAt: z[3], state: z[4] })),
    extraction: m.ex ? { isle: m.ex[0], at: m.ex[1] } : null,
    lava: m.lv / 100, stolen: m.st2,
    phaseName: ['pre', 'heist', 'overtime', 'eruption', 'escape', 'end'][m.ph],
  };
}
export function decodeFrame(f) {
  return {
    x: f[0] / 100, y: f[1] / 100, z: f[2] / 100, vx: f[3] / 100, vy: f[4] / 100, vz: f[5] / 100, facing: f[6] / 1000, yaw: f[7] / 1000, pitch: f[8] / 1000,
    flags: f[9], life: f[10], role: f[11], hp: f[12], weapon: f[13], act: f[14], inter: f[15], prog: f[16] / 100, egg: f[17], timer: f[18] / 1000, fx: f[19], stuckLeft: f[20] / 10,
    grounded: !!(f[9] & 1), sprint: !!(f[9] & 2), dash: !!(f[9] & 4), mantle: !!(f[9] & 8), stagger: !!(f[9] & 16), zone: !!(f[9] & 32), protect: !!(f[9] & 64),
    reloading: !!(f[9] & 128), knocked: !!(f[9] & 256), slam: !!(f[9] & 512), reveal: !!(f[9] & 1024), bot: !!(f[9] & 2048),
    stuck: !!(f[19] & 1), blind: !!(f[19] & 2), slow: !!(f[19] & 4), root: !!(f[19] & 8), immGlue: !!(f[19] & 16), immBlind: !!(f[19] & 32),
  };
}
function decodePrivate(a) {
  const n = MOVER_KEYS.length, mv = unpackMover(a.slice(0, n));
  const cd = {}; CD_KEYS.forEach((k, i) => { cd[k] = a[n + i] / 1000; });
  const o = n + CD_KEYS.length;
  return { mv, cd, ammo: a[o], reload: a[o + 1] / 1000, fx: Float64Array.from(a.slice(o + 2, o + 2 + FX_COUNT), (v) => v / 1000), imm: Float64Array.from(a.slice(o + 2 + FX_COUNT, o + 2 + 2 * FX_COUNT), (v) => v / 1000) };
}

function applyState(S, s) {
  if (!S.table || !Array.isArray(s.frames) || !s.frames.every((f) => Array.isArray(f) && f.length === FRAME_LEN)) return;
  const newRound = s.epoch !== S.epoch;
  S.epoch = s.epoch; S.phase = s.phase; S.me = s.seat ?? S.me;
  const M = decodeMatch(s.m);
  M.frames = s.frames.map(decodeFrame);
  M.events = s.events || [];
  M.result = s.result; M.lost = s.lost; M.until = s.until; M.roomPhase = s.phase;
  const now = performance.now();
  if (newRound) {
    S.snaps.length = 0;
    S.tickEst = M.tick;
    S.pred.acc = S.pred.sendBuf.length = 0;
  }
  S.snaps.push({ tick: M.tick, at: now, frames: M.frames });
  while (S.snaps.length > 30) S.snaps.shift();
  S.serverTick = M.tick;
  S.view = M; S.newRound = newRound || S.newRound;
  if (Array.isArray(s.me)) {
    S.private = decodePrivate(s.me);
    S.private.recvAt = now;
    S.ack = s.ack || 0;
    reconcile(S, M, newRound);
  }
}

// ---------- prediction ----------
export function selfPlayer(S) {
  const f = S.view?.frames[S.me], P = S.private;
  if (!f || !P) return null;
  // Effects tick down locally between snapshots so prediction expires them on time.
  const age = (performance.now() - (P.recvAt || 0)) / 1000;
  const fx = P.fx.map((v) => Math.max(0, v - age));
  return { fx, imm: P.imm, life: f.life, role: f.role, egg: f.egg, cd: { slam: Math.max(0, P.cd.slam - age) } };
}
function predMods(S) {
  const p = selfPlayer(S), M = S.view;
  if (!p) return null;
  return modsFor(p, M.phase, M.t + (performance.now() - (S.snaps.at(-1)?.at || 0)) / 1000, p.cd.slam <= 0);
}
function reconcile(S, M, newRound) {
  const P = S.pred, server = S.private.mv;
  P.pending = P.pending.filter((c) => c.seq > S.ack);
  const before = { x: P.mv.x, y: P.mv.y, z: P.mv.z };
  const mv = copyMover(server, newMover());
  const mods = predMods(S);
  if (mods && !newRound) for (const c of P.pending) { stepMovement(mv, c, mods, S.world); quantizeMover(mv); }
  if (newRound || !P.ready) { P.pending = []; P.err.x = P.err.y = P.err.z = 0; P.ready = true; copyMover(mv, P.prev); }
  else {
    // Visual error offset decays smoothly instead of snapping.
    P.err.x += before.x - mv.x; P.err.y += before.y - mv.y; P.err.z += before.z - mv.z;
    P.prev.x += mv.x - before.x; P.prev.y += mv.y - before.y; P.prev.z += mv.z - before.z;
    if (Math.hypot(P.err.x, P.err.y, P.err.z) > CONFIG.net.snapDistance) { P.err.x = P.err.y = P.err.z = 0; copyMover(mv, P.prev); }
  }
  P.mv = mv;
}

// Advance own prediction by fixed 60 Hz steps; returns movement events of the last step.
export function predict(S, dt, sample, onStep) {
  const P = S.pred;
  if (!P.ready || !S.view) return;
  P.acc = Math.min(P.acc + dt, 0.25);
  const mods = predMods(S);
  if (!mods) return;
  while (P.acc >= DT) {
    P.acc -= DT;
    const cmd = quantize(sample(emptyCmd()));
    cmd.seq = ++P.seq;
    copyMover(P.mv, P.prev);
    const ev = stepMovement(P.mv, cmd, mods, S.world);
    quantizeMover(P.mv);
    onStep?.(ev, cmd);
    P.pending.push(cmd);
    P.sendBuf.push(cmd);
    if (P.pending.length > 120) P.pending.shift();
    if (P.sendBuf.length >= 2) flush(S);
  }
  const k = Math.exp(-CONFIG.net.errorDecay * dt);
  P.err.x *= k; P.err.y *= k; P.err.z *= k;
}
function flush(S) {
  const P = S.pred, buf = P.sendBuf.splice(0);
  if (!buf.length || S.lost || S.phase !== 'play') return;
  S.send({ k: 'move', epoch: S.epoch, seq: buf.at(-1).seq, c: buf.map(packCmd), r: S.latency });
}
// Rendered own position: interpolated between fixed steps, plus the decaying correction.
export function selfRender(S) {
  const P = S.pred, a = P.acc / DT;
  return {
    x: mix(P.prev.x, P.mv.x, a) + P.err.x, y: mix(P.prev.y, P.mv.y, a) + P.err.y, z: mix(P.prev.z, P.mv.z, a) + P.err.z,
    facing: P.prev.facing + wrap(P.mv.facing - P.prev.facing) * a, mv: P.mv,
  };
}

// ---------- interpolation (remote players, 100 ms behind) ----------
export function interpolate(S, dt) {
  const latest = S.snaps.at(-1);
  if (!latest) return null;
  S.tickEst = playbackTick(S.tickEst, dt, latest.tick, (performance.now() - latest.at) / 1000);
  const renderTick = S.tickEst - CONFIG.net.interpDelay * CONFIG.net.tickHz;
  const snaps = S.snaps;
  let b = snaps.findIndex((s) => s.tick >= renderTick);
  if (b < 0) b = snaps.length - 1;
  const B = snaps[b], A = snaps[Math.max(0, b - 1)];
  const k = A === B ? 1 : clamp((renderTick - A.tick) / Math.max(1, B.tick - A.tick));
  return B.frames.map((fb, i) => {
    const fa = A.frames[i] || fb;
    const teleport = Math.hypot(fb.x - fa.x, fb.z - fa.z) > 4 || fa.life !== fb.life;
    const t = teleport ? 1 : k;
    return { ...fb, x: mix(fa.x, fb.x, t), y: mix(fa.y, fb.y, t), z: mix(fa.z, fb.z, t), facing: fa.facing + wrap(fb.facing - fa.facing) * t, yaw: fa.yaw + wrap(fb.yaw - fa.yaw) * t, pitch: mix(fa.pitch, fb.pitch, t) };
  });
}
export { PROJ_TYPES, PHASE, LIFE };
