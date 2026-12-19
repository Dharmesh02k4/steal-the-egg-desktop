// Clip-driven body animation. assets/motion.bin holds CC0 clips retargeted to the game skeleton
// (tools/anim/build.py). The procedural pose stays underneath for arms, cloth and status layers.
import * as THREE from 'three';

const { sin, cos, abs, min, max, hypot, atan2, PI, exp, sqrt, acos } = Math;
const clamp = (a, l = 0, h = 1) => max(l, min(h, a)), TAU = PI * 2;
const damp = (a, b, k, dt) => a + (b - a) * (1 - exp(-k * dt)), wrap = (x) => atan2(sin(x), cos(x));
const motionUrl = new URL('../../assets/motion.bin', import.meta.url);
let pack = null;

export function parseMotion(buffer) {
  const n = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const B = head.bones.length, start = 4 + n;
  for (const c of Object.values(head.clips)) {
    c.q = new Int16Array(buffer, start + c.at, c.frames * B * 4);
    c.base = new Float32Array(buffer, start + c.at + c.frames * B * 8, c.frames * 3);
    c.span = c.loop ? c.frames : c.frames - 1;          // frames per period
  }
  pack = head;
  return head;
}
export async function loadMotion() {
  const response = await fetch(motionUrl);
  if (!response.ok) throw new Error('Animation clips HTTP ' + response.status);
  return parseMotion(await response.arrayBuffer());
}
export const hasMotion = () => !!pack;
export const motionPack = () => pack;

const NB = 17, Q = NB * 4;
// Sample a clip at `time` seconds into out (quaternions) and outB (pelvis position in hip heights).
function sample(c, time, out, outB) {
  let f = (time / c.period) * c.span, a, b;
  if (c.loop) { f = ((f % c.frames) + c.frames) % c.frames; a = Math.floor(f); b = (a + 1) % c.frames; }
  else { f = clamp(f, 0, c.frames - 1); a = Math.floor(f); b = min(a + 1, c.frames - 1); }
  const u = f - a, q = c.q, A = a * Q, Bo = b * Q;
  for (let i = 0; i < Q; i += 4) {
    const ax = q[A + i], ay = q[A + i + 1], az = q[A + i + 2], aw = q[A + i + 3];
    let bx = q[Bo + i], by = q[Bo + i + 1], bz = q[Bo + i + 2], bw = q[Bo + i + 3];
    if (ax * bx + ay * by + az * bz + aw * bw < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
    const x = ax + (bx - ax) * u, y = ay + (by - ay) * u, z = az + (bz - az) * u, w = aw + (bw - aw) * u, k = 1 / sqrt(x * x + y * y + z * z + w * w);
    out[i] = x * k; out[i + 1] = y * k; out[i + 2] = z * k; out[i + 3] = w * k;
  }
  for (let i = 0; i < 3; i++) outB[i] = c.base[a * 3 + i] + (c.base[b * 3 + i] - c.base[a * 3 + i]) * u;
}
// dst = lerp(dst, src, w), shortest way round, renormalised.
function mixPose(dst, dstB, src, srcB, w) {
  if (w <= 0) return;
  if (w >= 1) { dst.set(src); dstB.set(srcB); return; }
  for (let i = 0; i < Q; i += 4) {
    const s = dst[i] * src[i] + dst[i + 1] * src[i + 1] + dst[i + 2] * src[i + 2] + dst[i + 3] * src[i + 3] < 0 ? -w : w;
    const x = dst[i] * (1 - w) + src[i] * s, y = dst[i + 1] * (1 - w) + src[i + 1] * s, z = dst[i + 2] * (1 - w) + src[i + 2] * s, q = dst[i + 3] * (1 - w) + src[i + 3] * s;
    const k = 1 / sqrt(x * x + y * y + z * z + q * q);
    dst[i] = x * k; dst[i + 1] = y * k; dst[i + 2] = z * k; dst[i + 3] = q * k;
  }
  for (let i = 0; i < 3; i++) dstB[i] += (srcB[i] - dstB[i]) * w;
}

const P = new Float32Array(Q), PB = new Float32Array(3), S = new Float32Array(Q), SB = new Float32Array(3), G = new Float32Array(Q), GB = new Float32Array(3);
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), q4 = new THREE.Quaternion();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), E = new THREE.Euler(0, 0, 0, 'YXZ');
const IDX = { base: 0, body: 1, chest: 2, neck: 3, head: 4, uR: 5, lR: 6, palmR: 7, uL: 8, lL: 9, palmL: 10, thighR: 11, kneeR: 12, footR: 13, thighL: 14, kneeL: 15, footL: 16 };

function state(r) {
  const bones = [r.base, r.body, r.chest, r.neck, r.head, r.arms[0].u, r.arms[0].l, r.arms[0].palm, r.arms[1].u, r.arms[1].l, r.arms[1].palm,
    r.legs[0].thigh, r.legs[0].knee, r.legs[0].foot, r.legs[1].thigh, r.legs[1].knee, r.legs[1].foot];
  return { bones, phase: 0, step: 0, speed: 0, dir: 0, back: false, idle: 0, air: 0, mantle: 0, emote: 0, emoteT: 0, emoteKind: '', landT: 9, landW: 0, land0: 0, crawlT: 0, arm: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()], wArm: [0, 0] };
}

// Raise one ankle by `lift` metres with a two-bone solve; the foot keeps its world orientation.
function liftFoot(r, leg, lift) {
  const base = r.base, { thigh, knee, foot } = leg, L1 = r.dim.thigh, L2 = r.dim.shin;
  q1.copy(base.quaternion).multiply(thigh.quaternion);                       // thigh in mesh space
  q2.copy(q1).multiply(knee.quaternion);                                     // shin in mesh space
  q3.copy(q2).multiply(foot.quaternion);                                     // foot in mesh space
  const hip = v1.copy(thigh.position).applyQuaternion(base.quaternion).add(base.position);
  const ankle = v2.copy(foot.position).applyQuaternion(q2).add(v3.copy(knee.position).applyQuaternion(q1)).add(hip);
  const from = v3.copy(ankle).sub(hip), to = v4.copy(from); to.y += lift;
  const len0 = from.length(), len1 = clamp(to.length(), .2, L1 + L2 - .001);
  const inner = (len) => acos(clamp((L1 * L1 + L2 * L2 - len * len) / (2 * L1 * L2), -1, 1));
  knee.quaternion.multiply(q4.setFromAxisAngle(X, inner(len0) - inner(len1)));
  q2.copy(q1).multiply(knee.quaternion);
  const now = v2.copy(foot.position).applyQuaternion(q2).add(v3.copy(knee.position).applyQuaternion(q1));   // hip to ankle after the knee change
  q4.setFromUnitVectors(now.normalize(), to.normalize());
  q1.premultiply(q4);
  thigh.quaternion.copy(q4.copy(base.quaternion).invert()).multiply(q1);
  q2.copy(q1).multiply(knee.quaternion);
  foot.quaternion.copy(q2.invert()).multiply(q3);
}

/**
 * Called after the procedural pose has written every bone. Replaces the body with blended clips,
 * then lets the procedural arms through wherever an action needs them. Same `s` as pose().
 */
export function animate(r, s, t, dt) {
  if (!pack) return false;
  const m = r.mo ??= state(r), C = pack.clips, k = r.dim.hip / pack.hip, B = m.bones;
  // Remember what the procedural layer wanted for the arms before overwriting them.
  for (let i = 0; i < 6; i++) m.arm[i].copy(B[5 + i].quaternion);

  const fwd = s.forward ?? s.speed ?? 0, lat = s.lateral || 0;
  const moving = s.crawl || s.stuck ? 0 : s.dash ? 8 : min(hypot(fwd, lat), 9);
  m.speed = damp(m.speed, moving, 14, dt);
  // Legs turn toward the travel direction, the chest turns back; past ~110 degrees the cycle runs in reverse.
  let dir = moving > .5 ? atan2(lat, fwd) : 0;
  if (moving > .5) { if (!m.back && abs(dir) > 2.0) m.back = true; else if (m.back && abs(dir) < 1.7) m.back = false; } else m.back = false;
  if (m.back) dir = wrap(dir - PI);
  m.dir = damp(m.dir, clamp(dir, -1.45, 1.45), 12, dt);

  const vw = C.walk.speed * k, vr = C.run.speed * k * .86, vs = C.sprint.speed * k * .97, sp = m.speed;
  let wIdle = 0, wWalk = 0, wRun = 0, wSprint = 0;
  if (sp < vw) { wWalk = sp / vw; wIdle = 1 - wWalk; } else if (sp < vr) { wRun = (sp - vw) / (vr - vw); wWalk = 1 - wRun; } else { wSprint = clamp((sp - vr) / (vs - vr)); wRun = 1 - wSprint; }
  const gait = wWalk + wRun + wSprint, air = r.air;
  if (gait > .001) {
    const stride = (wWalk * C.walk.speed * C.walk.period + wRun * C.run.speed * C.run.period + wSprint * C.sprint.speed * C.sprint.period) * k / gait;
    const d = sp / stride * dt * (1 - .7 * air);
    m.phase = (m.phase + (m.back ? -d : d) + 1) % 1; m.step = (m.step + d) % 1;
  }
  r.phase = m.step;
  m.idle += dt;
  const at = (c) => ((m.phase + c.strike) % 1) * c.period;

  // Ground locomotion.
  const dizzy = r.blind * wIdle;
  sample(C.idle, m.idle + (s.seed || 0) * .7, P, PB);
  if (dizzy > .01) { sample(C.dizzy, m.idle, S, SB); mixPose(P, PB, S, SB, dizzy); }
  if (gait > .001) {
    let acc = 0;
    if (wWalk > .001) { sample(C.walk, at(C.walk), G, GB); acc = wWalk; }
    if (wRun > .001) { sample(C.run, at(C.run), S, SB); if (acc) mixPose(G, GB, S, SB, wRun / (acc + wRun)); else { G.set(S); GB.set(SB); } acc += wRun; }
    if (wSprint > .001) { sample(C.sprint, at(C.sprint), S, SB); if (acc) mixPose(G, GB, S, SB, wSprint / (acc + wSprint)); else { G.set(S); GB.set(SB); } }
    mixPose(P, PB, G, GB, gait);
  }
  // Airborne: rising pose, then the fall.
  if (air > .01) {
    m.air += dt;
    sample(C.air, m.air * .6, S, SB);
    const fall = clamp((-(s.vy || 0) - 3) / 7);
    if (fall > .01) { sample(C.fall, m.air, G, GB); mixPose(S, SB, G, GB, fall); }
    SB[1] = max(SB[1], 1);                                // the capsule already carries the height
    mixPose(P, PB, S, SB, air);
  } else m.air = 0;
  // Landing: a short dip from the crouch of the landing clip, scaled by impact.
  if (r.land > m.land0 + .05) m.landT = 0;
  m.land0 = r.land; m.landT += dt;
  m.landW = damp(m.landW, m.landT < .16 ? clamp(r.land * 1.3) * .75 : 0, m.landT < .16 ? 30 : 7, dt);
  if (m.landW > .01 && air < .5) { sample(C.land, .13 + m.landT * .7, S, SB); mixPose(P, PB, S, SB, m.landW * (1 - air)); }
  // Holding an interaction (pick-up, revive, secure).
  if (r.bend > .01) { sample(C.interact, m.idle, S, SB); mixPose(P, PB, S, SB, r.bend * (1 - gait * .6)); }
  // Emotes.
  const kind = s.emote === 'win' ? 'win' : s.emote === 'lose' ? 'lose' : s.emote === 'transform' ? 'power' : s.emote && C[s.emote] ? s.emote : '';
  if (kind && kind !== m.emoteKind) { m.emoteKind = kind; m.emoteT = 0; }
  m.emote = damp(m.emote, kind ? 1 : 0, 9, dt); m.emoteT += dt;
  if (m.emote > .01 && m.emoteKind) { sample(C[m.emoteKind], m.emoteT, S, SB); mixPose(P, PB, S, SB, m.emote); }
  if (!kind && m.emote < .01) m.emoteKind = '';
  // Downed.
  const crawl = r.crawl;
  if (crawl > .01) { m.crawlT += dt * clamp((s.crawlSpeed || 0) / (.96 * k), 0, 1.6); sample(C.crawl, m.crawlT, S, SB); mixPose(P, PB, S, SB, crawl); }
  // Mantle: driven by the climb's own progress.
  m.mantle = damp(m.mantle, s.mantle != null ? 1 : 0, s.mantle != null ? 40 : 12, dt);
  if (m.mantle > .01) { sample(C.mantle, clamp(s.mantle ?? 1) * C.mantle.period, S, SB); SB[0] = SB[2] = 0; SB[1] = min(SB[1], 1.02); mixPose(P, PB, S, SB, m.mantle); }

  for (let i = 0; i < NB; i++) B[i].quaternion.set(P[i * 4], P[i * 4 + 1], P[i * 4 + 2], P[i * 4 + 3]);
  const H = r.dim.hip, limp = s.limp ? .05 * max(0, sin(m.phase * TAU)) * gait : 0;
  r.base.position.set(PB[0] * H, (PB[1] - limp - .06 * r.stuck) * H, PB[2] * H);

  // Travel direction: turn the pelvis, hand the turn back through the spine.
  const warp = m.dir * gait * (1 - crawl) * (1 - m.mantle);
  if (abs(warp) > .002) {
    r.base.quaternion.premultiply(q1.setFromAxisAngle(Y, warp));
    r.body.quaternion.premultiply(q1.setFromAxisAngle(Y, -warp * .45));
    r.chest.quaternion.premultiply(q1.setFromAxisAngle(Y, -warp * .55));
  }
  // Aim twist, tag swing, stuck wiggle, lean of a dash, and the head following the view.
  const free = (1 - crawl) * (1 - m.emote) * (1 - m.mantle), act = s.act || 0;
  const kAct = clamp((s.actAge || 0) / (act === 1 ? .42 : .3)), swing = act === 1 || act === 4 ? sin(kAct * PI) : 0;
  const twist = ((s.aimYaw || 0) * .5 * r.aim + r.stuck * sin(t * 9.5) * .3 + swing * (act === 1 ? .55 : .4)) * free;
  const lean = (.3 * r.burst + .1 * r.blind - r.kick * .05) * free;
  if (abs(twist) > .001 || abs(lean) > .001) {
    r.body.quaternion.multiply(q1.setFromEuler(E.set(lean * .55, twist * .4, 0)));
    r.chest.quaternion.multiply(q1.setFromEuler(E.set(lean * .45, twist * .6, 0)));
  }
  const look = clamp((s.aimYaw || 0) - twist, -1, 1) * .7 * free + (s.menu ? .19 + .04 * sin(t * 1.1) : 0);
  const nod = -(s.aimPitch || 0) * .55 * free;
  if (abs(look) > .001 || abs(nod) > .001) {
    r.neck.quaternion.multiply(q1.setFromEuler(E.set(nod * .4, look * .4, 0)));
    r.head.quaternion.multiply(q1.setFromEuler(E.set(nod * .6, look * .6, 0)));
  }
  // Arms: actions keep their procedural poses, everything else swings with the clip.
  const hold = r.holding, gun = s.gun ? 1 : 0, both = max(s.slam ? 1 : 0, r.stuck, r.blind);
  const wR = max(r.aim, swing, both, gun * .5, s.menu && gun ? 1 : 0) * free;
  const wL = max(hold, hold < .5 ? r.aim : 0, both, s.menu ? 1 : 0) * free;
  m.wArm[0] = damp(m.wArm[0], wR, 18, dt); m.wArm[1] = damp(m.wArm[1], wL, 18, dt);
  for (let a = 0; a < 2; a++) if (m.wArm[a] > .003) for (let j = 0; j < 3; j++) B[5 + a * 3 + j].quaternion.slerp(m.arm[a * 3 + j], m.wArm[a]);
  // Feet follow steps and slopes sampled by the procedural layer.
  if (air < .3 && crawl < .1 && m.mantle < .1) for (const leg of r.legs) if (abs(leg.offset || 0) > .004) liftFoot(r, leg, leg.offset * (1 - air));
  return true;
}
