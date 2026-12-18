import { arenaSpec, SIZES } from '../shared/arenas.js';
import { CONFIG } from '../shared/game.config.ts';
import { createMatch, stepMatch, packFrame, packPrivate, packMatch, pickVault, statsOf, debugOp } from '../shared/match.js';
import { unpackCmd, emptyCmd } from '../shared/protocol.js';

export const ROOM_VERSION = 8;
export const SEATS = 2 * Math.max(...SIZES);

// One authority per code, in the host's browser or a room server.
// A connection has control of just one seat. Only this simulation may award eggs or points.
// v2 keeps the v1 room lifecycle (join, resume tokens, lobby, ready, pause on disconnect,
// rate limits, snapshots) and swaps the game simulation for the Heist → Escape match.
export function createRoom(code, send, drop, now = () => Date.now(), { localOnly = false } = {}) {
  const { max, round, floor, min } = Math;
  const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
  let teamSize = CONFIG.match.teamSize, arenaId = 'caldera';
  let phase = 'empty', roster = Array(SEATS).fill(null), handles = new Map(), serial = 0, epoch = 0, nextTick = now(), phaseEnd = 0, paused = 0, lastState = 0;
  let difficulty = CONFIG.bots.difficulty, suddenDeath = CONFIG.match.suddenDeath, bots = { A: 0, B: 0 };
  let debugRoom = false, resultHold = false, match = null, lineup = [], roundIndex = 0, rounds = [], score = { A: 0, B: 0 }, stats = [], finalInfo = null, events = [];
  const idle = () => emptyCmd();
  function cleanName(v) { return String(v || '').normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').trim().slice(0, 16); }
  function cleanLook(obj) { let out = {}; for (let [k, hi] of Object.entries({ top: 5, cut: 3, skin: 4, hair: 4, glasses: 2, gender: 1, beard: 1 })) { let v = obj?.[k]; out[k] = Number.isInteger(v) ? clamp(v, 0, hi) : 0; } return out; }
  const humans = (team) => roster.filter((s) => s && s.team === team).length;
  const kits = [{ top: 2, cut: 0, skin: 1, glasses: 2, hair: 0, beard: 1, gender: 0 }, { top: 1, cut: 3, skin: 2, glasses: 0, hair: 1, beard: 0, gender: 1 }, { top: 4, cut: 1, skin: 3, glasses: 0, hair: 1, beard: 0, gender: 0 }, { top: 5, cut: 2, skin: 4, glasses: 0, hair: 2, beard: 0, gender: 1 }, { top: 0, cut: 0, skin: 0, glasses: 1, hair: 3, beard: 0, gender: 0 }, { top: 3, cut: 2, skin: 2, glasses: 0, hair: 4, beard: 0, gender: 1 }, { top: 2, cut: 1, skin: 4, glasses: 1, hair: 1, beard: 1, gender: 0 }, { top: 1, cut: 3, skin: 0, glasses: 0, hair: 2, beard: 0, gender: 1 }];

  function eventFX(type, ...args) { if (events.length < 96) events.push([type, ...args]); }
  function greet(id) { let seat = handles.get(id); send(id, { k: 'welcome', v: ROOM_VERSION, code, seat, token: roster[seat].token }); }
  // Lobby table: two teams, people first, then explicit bots, then open seats.
  function teams() {
    const out = { A: [], B: [] };
    roster.forEach((s, i) => { if (s) out[s.team].push({ slot: i, name: s.name, look: s.look, ready: s.ready, alive: !!s.id, bot: false, team: s.team }); });
    let b = 0;
    for (const t of ['A', 'B']) {
      const extra = min(bots[t], teamSize - out[t].length);
      for (let k = 0; k < extra; k++, b++) out[t].push({ slot: -1, name: CONFIG.bots.names[b % 8], look: kits[(b + (t === 'B' ? 4 : 0)) % 8], ready: true, alive: true, bot: true, team: t });
    }
    return out;
  }
  function table(reason = '') {
    const t = teams();
    all({ k: 'lobby', code, phase, reason, teamSize, arenaId, difficulty, suddenDeath, teams: t, lineup: lineup.map((l) => ({ slot: l.slot, name: l.name, team: l.team, bot: l.bot, look: l.look })), round: roundIndex, score, rounds, final: finalInfo, people: roster.map((s, i) => s ? { i, name: s.name, ready: s.ready, alive: !!s.id, team: s.team } : null) });
  }
  function all(data) { for (let s of roster) if (s?.id) send(s.id, data); }
  function reject(id, why) { send(id, { k: 'reject', why }); drop(id); }
  function scrub() { for (let s of roster) if (s) { s.queue = []; s.lastCmd = idle(); s.seq = s.ack = 0; s.inputTime = 0; } }

  // Build the match lineup: people keep their team, bots fill every empty slot.
  function buildLineup() {
    const t = { A: [], B: [] };
    roster.forEach((s, i) => { if (s) t[s.team].push({ slot: i, name: s.name, look: s.look, team: s.team, bot: false }); });
    let b = 0;
    for (const team of ['A', 'B']) while (t[team].length < teamSize) { t[team].push({ slot: -1, name: CONFIG.bots.names[b % 8], look: kits[(b + (team === 'B' ? 4 : 0)) % 8], team, bot: true }); b++; }
    return [...t.A, ...t.B].map((l, seat) => ({ ...l, seat }));
  }
  function start() {
    if (phase !== 'lobby' || roster.some((s) => s && (!s.ready || !s.id))) return;
    lineup = buildLineup(); roundIndex = 0; rounds = []; score = { A: 0, B: 0 }; finalInfo = null;
    stats = lineup.map((l) => ({ seat: l.seat, steal: 0, extract: 0, bust: 0, down: 0, execute: 0, secure: 0, revive: 0, hit: 0, damage: 0 }));
    begin();
  }
  // Round plan: 2 rounds with a side swap, then sudden-death halves if tied.
  function roundPlan(i) {
    const base = CONFIG.match.rounds;
    if (i < base) return { stealerTeam: i % 2 === 0 ? 'A' : 'B', suddenDeath: false };
    return { stealerTeam: (i - base) % 2 === 0 ? 'A' : 'B', suddenDeath: true };
  }
  function begin() {
    epoch++;
    const plan = roundPlan(roundIndex);
    const prev = match ? new Map(match.players.map((p) => [p.seat, p.vault])) : new Map();
    match = createMatch({ arenaId, seats: lineup.map((l) => ({ ...l, vault: prev.get(l.seat) })), round: roundIndex, stealerTeam: plan.stealerTeam, score, suddenDeath: plan.suddenDeath, seed: (Math.random() * 1e9) | 0, difficulty });
    scrub(); phase = 'play'; nextTick = now(); events = []; table(); snapshot();
  }
  function endRound() {
    const r = match.result;
    score = { ...match.score };
    for (const st of statsOf(match)) { const t = stats[st.seat]; for (const k in st) if (k !== 'seat') t[k] += st[k]; }
    rounds.push({ ...r, round: roundIndex, suddenDeath: match.suddenDeath });
    phase = 'result'; phaseEnd = now() + (resultHold ? 60000 : CONFIG.match.roundResultSec * 1000); snapshot(); table();
  }
  function nextRound() {
    const base = CONFIG.match.rounds;
    roundIndex++;
    if (roundIndex < base) return begin();
    const sd = rounds.filter((r) => r.suddenDeath);
    if (roundIndex === base && score.A === score.B && suddenDeath) return begin();
    if (roundIndex > base && sd.length % 2 === 1) return begin();
    finalize();
  }
  function finalize() {
    const sd = rounds.filter((r) => r.suddenDeath);
    // Winner: points; sudden death breaks ties on eggs, then on total steal time.
    let winner = score.A > score.B ? 'A' : score.B > score.A ? 'B' : '';
    if (!winner && sd.length) {
      const a = sd.filter((r) => r.stealerTeam === 'A'), b = sd.filter((r) => r.stealerTeam === 'B');
      const ea = a.reduce((s, r) => s + r.stolen, 0), eb = b.reduce((s, r) => s + r.stolen, 0);
      const ta = a.reduce((s, r) => s + r.stealTimes.reduce((x, y) => x + y, 0), 0), tb = b.reduce((s, r) => s + r.stealTimes.reduce((x, y) => x + y, 0), 0);
      winner = ea > eb ? 'A' : eb > ea ? 'B' : ea && ta < tb ? 'A' : ea && tb < ta ? 'B' : '';
    }
    finalInfo = { winner, score, rounds, stats };
    phase = 'final'; snapshot(); table();
  }
  function lobby(reason = '') {
    phase = 'lobby'; paused = 0; match = null; lineup = []; finalInfo = null; for (let [i, s] of roster.entries()) if (s) s.ready = i === 0;
    scrub(); events = []; table(reason);
  }
  function enter(id, m) {
    let name = typeof m.name === 'string' ? cleanName(m.name) : '', slot = roster.findIndex((s) => s && s.token === m.token);
    if (m.v !== ROOM_VERSION || m.code !== code) return reject(id, 'Check your code and game version.');
    if (slot >= 0) {
      let seat = roster[slot];
      // Only the connected client holds this random, per-seat resume token.
      if (seat.deadline && now() >= seat.deadline) return reject(id, 'This seat expired. Rejoin from the lobby.');
      if (seat.id) { handles.delete(seat.id); drop(seat.id); }
      seat.id = id; seat.last = now(); seat.deadline = 0; seat.seq = 0; seat.ack = 0; seat.queue = []; handles.set(id, slot);
      greet(id); if (paused && !roster.some((s) => s && !s.id)) { phaseEnd += now() - paused; paused = 0; nextTick = now(); scrub(); }
      table(); if (phase !== 'lobby') snapshot(); return;
    }
    if (m.token) return reject(id, 'This seat expired. Join again with the room code.');
    if (phase === 'empty' && !m.create) return reject(id, 'Room not found. Check the code with the host.');
    if (phase !== 'empty' && m.create) return reject(id, 'This code is in use. Please create a new room.');
    if (phase !== 'lobby' && phase !== 'empty') return reject(id, 'This match has started. Join when the players are back in the room.');
    if (!name) return reject(id, 'Enter a player name.');
    if (phase === 'empty') {
      if (SIZES.includes(m.teamSize)) teamSize = m.teamSize;
      arenaId = arenaSpec(m.arenaId ?? 'caldera').id;
    }
    slot = roster.indexOf(null);
    if (slot < 0 || humans('A') + humans('B') >= 2 * teamSize) return reject(id, 'All ' + 2 * teamSize + ' seats are taken.');
    const base = name.slice(0, 12); let suffix = 2;
    while (roster.some((s) => s && s.name.toLowerCase() === name.toLowerCase())) name = base + ' ' + suffix++;
    let token = Array.from(crypto.getRandomValues(new Uint8Array(18)), (a) => a.toString(16).padStart(2, '0')).join('');
    const team = humans('A') <= humans('B') && humans('A') < teamSize ? 'A' : 'B';
    roster[slot] = { id, name, look: cleanLook(m.look), token, team, ready: slot === 0, last: now(), seq: 0, ack: 0, queue: [], lastCmd: idle(), inputTime: 0, rate: 0, at: now(), rtt: 0 };
    if (bots[team] > teamSize - humans(team)) bots[team] = teamSize - humans(team);
    if (slot === 0) {
      phase = 'lobby';
      if (Number.isInteger(m.difficulty)) difficulty = clamp(m.difficulty, 0, 2);
      if (m.solo === true) { bots = { A: teamSize - 1, B: teamSize }; debugRoom = m.debug === true; }
    }
    handles.set(id, slot); greet(id); table();
  }
  function input(id, m) {
    if (phase === 'closed' || !m || typeof m !== 'object') return;
    let i = handles.get(id), s = roster[i];
    if (!s) { if (m.k === 'hello') enter(id, m); else reject(id, 'Join the room first.'); return; }
    let stamp = now(); s.last = stamp;
    if (stamp - s.at >= 1000) { s.at = stamp; s.rate = 0; }
    if (++s.rate > 95) return;
    if (m.k === 'leave') { disconnect(id, true); return; }
    if (m.k === 'ping') { send(id, { k: 'pong', t: Number.isFinite(m.t) ? m.t : 0 }); return; }
    if (phase === 'lobby') {
      if (m.k === 'ready' && i !== 0) { s.ready = !!m.on; table(); }
      if (m.k === 'team' && (m.team === 'A' || m.team === 'B') && m.team !== s.team && humans(m.team) < teamSize) {
        s.team = m.team; bots[m.team] = min(bots[m.team], teamSize - humans(m.team));
        for (let j = 1; j < roster.length; j++) if (roster[j] && j !== i) roster[j].ready = roster[j].ready && j !== i;
        table();
      }
      if (i === 0 && m.k === 'bot' && (m.team === 'A' || m.team === 'B')) {
        bots[m.team] = clamp(bots[m.team] + (m.add ? 1 : -1), 0, teamSize - humans(m.team)); table();
      }
      if (i === 0 && m.k === 'settings') {
        if (SIZES.includes(m.teamSize)) {
          if (m.teamSize < max(humans('A'), humans('B'))) return table('Move players before reducing the team size.');
          teamSize = m.teamSize;
          for (const t of ['A', 'B']) bots[t] = min(bots[t], teamSize - humans(t));
        }
        if (arenaSpec(m.arenaId).id === m.arenaId) arenaId = m.arenaId;
        if (Number.isInteger(m.difficulty)) difficulty = clamp(m.difficulty, 0, 2);
        if (typeof m.suddenDeath === 'boolean') suddenDeath = m.suddenDeath;
        for (let j = 1; j < roster.length; j++) if (roster[j]) roster[j].ready = false; table();
      }
      if (i === 0 && m.k === 'start') start();
      return;
    }
    if (m.k === 'lobby' && i === 0 && phase === 'final') { lobby(); return; }
    if (m.k === 'dbg' && debugRoom && i === 0) {
      if (m.op === 'holdResults') resultHold = !!m.on;
      if (m.op === 'final' && match) {
        score = { A: m.a ?? 5, B: m.b ?? 3 };
        for (const p of match.players) { const t = stats[p.seat]; t.steal += p.seat % 3; t.bust += (p.seat + 1) % 3; t.hit += p.seat % 4; t.extract += p.seat === 0 ? 2 : 0; t.revive += p.seat === 1 ? 1 : 0; }
        rounds.push({ ...(match.result || { stolen: 3, extracted: 1, points: 5, stealTimes: [] }), round: roundIndex, suddenDeath: false, stealerTeam: 'A' });
        finalize();
      }
      const l = lineup.find((x) => x.slot === 0);
      if (l && phase === 'play') debugOp(match, l.seat, m);
      return;
    }
    if (m.k === 'pick' && phase === 'play' && Number.isInteger(m.vault)) {
      const l = lineup.find((x) => x.slot === i);
      if (l) { pickVault(match, l.seat, m.vault); }
      return;
    }
    if (m.k !== 'move' || paused || phase !== 'play' || m.epoch !== epoch || !Number.isSafeInteger(m.seq) || m.seq <= s.seq) return;
    if (!Array.isArray(m.c) || m.c.length < 1 || m.c.length > 8) return;
    if (Number.isFinite(m.r)) s.rtt = clamp(m.r, 0, 1000);
    // Commands carry consecutive sequence numbers ending at m.seq.
    const first = m.seq - m.c.length + 1;
    m.c.forEach((a, k) => {
      const seq = first + k;
      if (seq <= s.seq) return;
      const cmd = unpackCmd(a, seq);
      if (cmd) s.queue.push(cmd);
    });
    s.seq = m.seq; s.inputTime = stamp;
    if (s.queue.length > 30) s.queue.splice(0, s.queue.length - 30);
  }
  function close(why) {
    phase = 'closed'; all({ k: 'closed', why }); for (let id of Array.from(handles.keys())) { handles.delete(id); drop(id); }
    roster.fill(null);
  }
  function disconnect(id, voluntary = false) {
    let i = handles.get(id), s = roster[i]; if (!s) return;
    handles.delete(id); s.id = null; s.queue = [];
    if (voluntary) {
      if (i === 0) { close('The host closed the room.'); return; }
      roster[i] = null;
      if (phase === 'lobby') table(s.name + ' left.');
      else if (phase === 'final') table();
      else lobby(s.name + ' left. This match was cancelled.');
    } else {
      s.deadline = now() + 15000;
      if (!['lobby', 'final'].includes(phase) && !paused) paused = now();
      table(); if (phase !== 'lobby') snapshot();
    }
  }
  // Pop one command per tick per person; repeat the last one if the queue runs dry.
  function commands() {
    const out = [], t = now();
    for (const l of lineup) {
      if (l.slot < 0) continue;
      const s = roster[l.slot];
      if (!s) continue;
      let cmd = null;
      if (s.queue.length > CONFIG.net.queueMax) {
        // Catch up after a hitch: merge the oldest command's buttons into the next one.
        const old = s.queue.shift(); s.queue[0].b |= old.b & ~s.lastCmd.b;
      }
      if (s.queue.length) { cmd = s.queue.shift(); s.ack = cmd.seq; s.lastCmd = cmd; }
      else cmd = t - s.inputTime > 430 || !s.id ? { ...idle(), yaw: s.lastCmd.yaw, pitch: s.lastCmd.pitch } : s.lastCmd;
      out[l.seat] = cmd;
      match.players[l.seat].rtt = s.rtt;
    }
    return out;
  }
  function snapshot() {
    if (phase === 'lobby' || phase === 'closed' || phase === 'empty' || !match) return;
    lastState = now(); let wait = roster.find((s) => s && !s.id);
    const ev = events.concat(match.events);
    match.events.length = 0; events = [];
    const base = {
      k: 'state', n: ++serial, epoch, phase, tick: match.tick, until: max(0, phaseEnd - (paused || lastState)), events: ev,
      lost: paused && wait ? [wait.name, max(0, wait.deadline - lastState)] : null,
      m: packMatch(match), frames: match.players.map(packFrame),
      result: match.result ? { ...match.result, score } : null,
    };
    for (const l of lineup) {
      const s = l.slot >= 0 ? roster[l.slot] : null;
      if (!s?.id) continue;
      send(s.id, { ...base, seat: l.seat, ack: s.ack, me: packPrivate(match.players[l.seat]) });
    }
  }
  function update() {
    let t = now(); if (phase === 'closed' || phase === 'empty') return;
    for (let [i, s] of roster.entries()) if (s) {
      // Only the Quick Play worker owns a single seat for its entire lifetime.
      // Its main thread may be compiling shaders or suspended in the background.
      if (!localOnly && s.id && t - s.last > 6400) { let id = s.id; disconnect(id); drop(id); }
      if (!s.id && s.deadline && t >= s.deadline) {
        if (i === 0) { close('The host disconnected.'); return; }
        roster[i] = null;
        if (phase === 'lobby' || phase === 'final') table(s.name + ' disconnected.');
        else lobby(s.name + ' could not reconnect. This match was cancelled.');
      }
    }
    if (phase === 'lobby' || phase === 'final') return;
    if (paused) { if (t - lastState > 220) snapshot(); return; }
    if (phase === 'result') {
      if (t >= phaseEnd) nextRound();
      else if (t - lastState > 210) snapshot();
      return;
    }
    if (phase === 'play') {
      let steps = 0;
      while (nextTick <= t && steps++ < 30 && phase === 'play') {
        const result = stepMatch(match, commands());
        nextTick += 1000 / CONFIG.net.tickHz;
        if (match.tick % CONFIG.net.snapshotEvery === 0 || result) snapshot();
        if (result) endRound();
      }
      if (t - nextTick > 500) nextTick = t;
    }
  }
  void round; void floor; void eventFX;
  return { input, disconnect, update, close, get phase() { return phase; } };
}
