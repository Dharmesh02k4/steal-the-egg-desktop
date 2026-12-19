# Net engine map: room authority, transports, client session

Covers `src/engine/{createRoom,roomWorker,transport}.js`, `src/client/{session,playback}.js`, `test/netcode.test.js`, `tools/check-rooms.mjs`, `vercel.json` at commit `a5cbd64`. "L" = line. *(probed)* = checked by driving `createRoom` from scratch scripts under Node 22.23.5; everything else is from reading.

## 1. Purpose & data flow

```
game.js -> session.js -> transport.js -> directAuthority -> roomWorker.js (Worker) -> createRoom -> shared/match.js
           decode, predict,  connectRoom | localRoom         fallback: createRoom on the main thread
           reconcile, interp PeerJS / BroadcastChannel / WebSocket (dead branch)
```

- **Authority** (`createRoom`): one instance per room code. Owns seats, lobby, rounds, the 60 Hz `stepMatch` loop and snapshots. Does no I/O: it is handed `send(id, msg)`, `drop(id)`, `now()`.
- **Runner**: `roomWorker.js` (module Worker with its own 60 Hz `setInterval`) or the main-thread fallback inside `directAuthority`. Tests call `createRoom` directly with a fake clock.
- **Transport**: online host = authority + relay to PeerJS data channels and same-origin tabs; guest = one channel to the host; solo = `localRoom`.
- **Session**: decodes snapshots, predicts the own mover, reconciles, interpolates remote players.

Authority per `update()` (createRoom L263): (1) per seat: silent > 6400 ms → `disconnect` + `drop` (skipped when `localOnly`); resume deadline passed → host seat: `close`; other seat: freed and, mid-match, everyone returns to the lobby. (2) `lobby`/`final`: return. Paused: snapshot every 220 ms. `result`: `nextRound()` at `phaseEnd`, else snapshot every 210 ms. (3) `play`: `while (nextTick <= t && steps++ < 30)` { `stepMatch(match, commands())`; `nextTick += 1000/60`; `snapshot()` when `tick % 2 === 0` or a result exists; `endRound()` on result }. A backlog over 500 ms is discarded.

Client per rendered frame (`game.js` L623, dt ≤ 0.1): `predict(S, dt, sample, onStep)` → `interpolate(S, dt)` → `selfRender(S)` overwrites `views[me]` → camera, HUD → `PL.update(views)` → render. Receiving is asynchronous: transport `receive` → session `handle` (`applyState` → `reconcile`) → `game.js onMessage` → `onState` (events → FX/audio/HUD, once per snapshot).

## 2. Files

### 2.1 `src/engine/createRoom.js`
Exports `ROOM_VERSION = 8`, `SEATS = 8`, and
`createRoom(code, send, drop, now = () => Date.now(), { localOnly = false } = {})` → `{ input(id, m), disconnect(id, voluntary = false), update(), close(why), get phase }`.

- `id` is an opaque Map key (`'self'`, `'rtc-…'`, a tab id; any unique string per socket). `drop(id)` is called after a reject, on seat takeover, on silence timeout and on `close`.
- `phase`: `'empty'` → `'lobby'` → `'play'` ⇄ `'result'` → `'final'` → `'lobby'`; `'closed'` is terminal.
- Closure state (L16–19): `teamSize, arenaId, roster[SEATS], handles (Map id→slot), serial, epoch, nextTick, phaseEnd, paused, lastState, difficulty, suddenDeath, bots {A, B}, debugRoom, resultHold, match, lineup, roundIndex, rounds, score, stats, finalInfo, events`.
- Roster seat (L134): `{ id, name, look, token, team, ready, last, deadline, seq, ack, queue, lastCmd, inputTime, rate, at, rtt }`. Slot 0 is the host for the room's life.
- Lineup entry (L53): `{ slot, name, look, team, bot, seat }`, team A first; bots have `slot: -1`.
- **Two indices.** *slot* = roster index (`welcome.seat`, `people[].i`, `teams[].slot`). *seat* = match index (`state.seat`, `frames[seat]`, `lineup[seat]`, `stats[].seat`). *(probed: slot 1 was seat 4 in 4v4.)*

Internals: `enter` L107 (create/join/resume), `input` L143, `start` L55, `buildLineup` L48, `begin` L67 (`epoch++`, `createMatch({arenaId, seats, round, stealerTeam, score, suddenDeath, seed, difficulty})`, `scrub()`, `table()` then `snapshot()`), `roundPlan`/`nextRound`/`finalize` L62–102 (two rounds with a side swap; if tied and `suddenDeath`, two 60 s halves; winner by points, then sudden-death eggs, then steal time), `endRound` L74, `lobby` L103, `commands` L228, `snapshot` L246, `disconnect` L212, `close` L208, `cleanName` (NFKC, 16 chars), `cleanLook` (ints clamped to `top 5, cut 3, skin 4, hair 4, glasses 2, gender 1, beard 1`).

Client → room:

| `k` | fields | accepted when |
|---|---|---|
| `hello` | `v, code, name, look, create, token, teamSize, arenaId, difficulty, solo, debug` | unseated id |
| `leave` | | seated |
| `ping` | `t` | seated; answers `pong` |
| `ready` | `on` | lobby, slot ≠ 0 |
| `team` | `team` | lobby, target team not full |
| `bot` | `team, add` | lobby, slot 0 |
| `settings` | `teamSize, arenaId, difficulty, suddenDeath` | lobby, slot 0; un-readies all others |
| `start` | | lobby, slot 0, all seats ready and connected |
| `lobby` | | `final`, slot 0 |
| `pick` | `vault` | `play` (pre-round, stealers) |
| `move` | `epoch, seq, c, r` | `play`, not paused, current `epoch`, `seq > seat.seq` |
| `dbg` | `op, …` | slot 0 of a room created with `solo` + `debug` |

`move.c`: 1–8 commands `[mx·100, my·100, yaw·1000, pitch·1000, buttons, weapon]` with consecutive seqs ending at `seq`. `r`: client RTT in ms (clamped 0–1000), used by lag compensation (`match.js` L366, L507).

Room → client:

| `k` | fields |
|---|---|
| `welcome` | `v, code, seat` (roster slot), `token` (36 hex chars) |
| `reject` | `why`, followed by `drop` |
| `closed` | `why` |
| `pong` | `t` |
| `lobby` | `code, phase, reason, teamSize, arenaId, difficulty, suddenDeath, teams, lineup, round, score, rounds, final, people` |
| `state` | `n, epoch, phase, tick, until, events, lost, m, frames, result, seat, ack, me` |

- `lobby.teams` = `{A, B}` of `{slot, name, look, ready, alive, bot, team}`; `lineup[]` = `{slot, name, team, bot, look}`; `final` = `{winner, score, rounds, stats}` or null; `people[SEATS]` = `{i, name, ready, alive, team}` or null.
- `state.until`: ms left of the result screen. `events`: `[type, ...args][]`, drained from `match.events`, sent once. `lost`: `[name, msLeft]` while paused. `result`: `{stolen, extracted, reason, stealerTeam, points, stealTimes, score}`. `ack`: last applied input seq of the recipient.
- `frames[seat]`: 21 ints (`FRAME_LEN`): `x, y, z, vx, vy, vz` (·100), `facing, yaw, pitch` (·1000), `flags, life, role, hp, weapon, act, inter.kind, progress` (·100), `egg, timer` (ms), `fx` bits, `stuckLeft` (·10).
- `me`: 57 ints: 33 `MOVER_KEYS` (·10000), 8 cooldowns (ms), `ammo`, `reload`, 7 effect and 7 immunity timers (ms).
- `m` (`packMatch`, `match.js` L831): `{ph, t, len, rd, sd, st, sc, tick, eg, pr, cl, pd, zn, ex, lv, st2}`.

Constants: 95 messages/s per seat (L149); queue cap 30 (L206); catch-up above `CONFIG.net.queueMax` = 4 (L235); neutral command after 430 ms without input (L240); silence 6400 ms (L268); resume window 15000 ms (L222).

### 2.2 `src/engine/roomWorker.js`
Module state `engine`. In: `{command: 'init', id, localOnly}` (create room, start `setInterval(update, 1000/60)`), `{command: 'gone', id}` → `disconnect`, anything else `{id, m}` → `input`. Out: `{to, data}` or `{to, drop: true}`.

### 2.3 `src/engine/transport.js`
Module constants: `LAG` (ms from `?lag=`, 0–1000; 0 without `location`), `lagged(fn)`, `SERVER_MODE = false`, `alphabet`, `validCode(s)` (`/^[A-HJ-NP-Z2-9]{6}$/`), `randomID(n)`. Exports: `localRoom, connectRoom, directAuthority, validCode, randomID, SERVER_MODE, LAG`; only the first two and `randomID` are imported elsewhere.

- `directAuthority(code, onMessage(id, m), onDrop(id), localOnly = false)` → `{ input(id, m), disconnect(id), close() }`. Creates `new Worker(new URL('./roomWorker.js', import.meta.url), {type: 'module'})`. Inputs are also kept in `pending` until the worker's first message, so `fallback()` (constructor throws, or `onerror` before start) can replay them into a main-thread `createRoom`. A worker error after start delivers `closed` to `'self'`.
- `connectRoom(start, onmessage(m), status(kind, value), fail(why))` → `{ send(m), stop(grace = true) }`. `start` = `{code, create, name, look, arenaId, teamSize, solo, debug}`; on welcome it is mutated (`token` set, `create = false`) so retries resume the seat. `status` kinds: `'progress'` (text), `'link'` (`'local' | 'direct' | 'server'`), `'lost'` (why).
  - Host (`start.create && !SERVER_MODE`): runs `directAuthority(code, relay, drop)`, own id `'self'`; PeerJS id `'eggrun2-' + code` on the public PeerJS broker; each inbound connection becomes `'rtc-' + randomID(18)` (at most `SEATS + 3`; closed on non-JSON serialization, no message within 9 s, a message over 1200 chars, or `m.create`); BroadcastChannel `'egg-v2-' + code` answers `{from, discover}` with `{to, here}` and accepts `{from, data}`.
  - Guest: BroadcastChannel discovery for 380 ms, else PeerJS `connect(remoteID, {reliable: true, serialization: 'json'})`; `hello` on open.
  - `relay` (host) skips a `play` snapshot when `bufferedAmount > 64000` (L68).
  - Timers: `ping` every 1600 ms; guest silent 4800 ms → `lost`; `lost` retries every 1150 ms for 15 s, but only after a first welcome; attempt timeout 16500 ms (3900 ms on retries).
  - WebSocket remnant `useSocket` (L106): `ws(s)://<location.host>/rooms/<code>`, one JSON text frame per message, inbound frames over 24000 chars ignored.
- `localRoom(start, onmessage, fail)` → `{ send, stop }`: `directAuthority(code, …, true)`, both directions wrapped in `lagged`.

### 2.4 `src/client/session.js`
Exports `openSession, decodeFrame, selfPlayer, predict, selfRender, interpolate`, plus re-exports `PROJ_TYPES, PHASE, LIFE`.

- `openSession({mode, code, name, look, create, arenaId, teamSize, onMessage, onStatus, onFail})` → `S` = `{mode, code, name, create, slot, me, table, epoch, phase, latency, snaps, serverTick, tickEst, view, private, ack, pred, lost, started, link, heartbeat, send(m), close(voluntary = true)}`. The caller must set `S.world` (`game.js` L242) and clears the sticky `S.newRound`. `mode === 'solo'` → `localRoom` plus its own 1600 ms ping.
- `S.pred` = `{mv, prev, pending, seq, acc, err {x, y, z}, sendBuf, ready}`.
- `S.view` (metres, seconds) = `{phase, t, len, round, suddenDeath, stealerTeam, score, tick, eggs, proj, clouds, puddles, zones, extraction, lava, stolen, phaseName, frames, events, result, lost, until, roomPhase}`.
- `decodeFrame(f)` → the frame fields above in metres/radians/seconds, plus booleans `grounded, sprint, dash, mantle, stagger, zone, protect, reloading, knocked, slam, reveal, bot` (`flags` bits 1…2048) and `stuck, blind, slow, root, immGlue, immBlind` (`fx` bits 1…32).
- `S.private` = `{mv, cd {glue, smoke, gust, tag, claw, blaster, slam, net}, ammo, reload, fx, imm, recvAt}`.
- `applyState` L68: ignored before the first `lobby` and unless every frame has `FRAME_LEN` entries. A new `epoch` clears `snaps`, `tickEst`, `pred.acc`, `pred.sendBuf`. Pushes `{tick, at, frames}` (max 30), then `reconcile`.
- `reconcile` L108: drops `pending` up to `ack`, copies the server mover, replays the rest (`stepMovement` + `quantizeMover`) with one `modsFor(...)` computed now, folds the position change into `pred.err`; above `CONFIG.net.snapDistance` (3 m) it snaps.
- `predict(S, dt, sample, onStep)` L126: accumulator capped at 0.25 s. Per 1/60 s step: `quantize(sample(emptyCmd()))`, `seq = ++pred.seq`, `prev ← mv`, `stepMovement`, `quantizeMover`, `onStep(ev, cmd)`, push to `pending` (max 120) and `sendBuf`. Every 2 commands `flush` sends `{k: 'move', epoch, seq, c, r: S.latency}` unless `S.lost` or `S.phase !== 'play'`. `err` decays at `CONFIG.net.errorDecay` (10/s).
- `selfRender(S)` → `{x, y, z, facing, mv}`: `prev`→`mv` by `acc / DT`, plus `err`.
- `interpolate(S, dt)` → new frame objects each call, or null. `renderTick = playbackTick(...) − 6`. Linear on `x, y, z, pitch`, short arc on `facing, yaw`; all other fields (velocity, flags, `act`) come from the later snapshot. Moves over 4 m or a `life` change are not blended.
- `selfPlayer(S)` → `{fx, imm, life, role, egg, cd: {slam}}`, effects aged since `recvAt`.

### 2.5 `src/client/playback.js`
`playbackTick(previous, dt, latest, age)` → next playback tick. `target = latest + clamp(age·60, 0, 6)`. More than 6 ticks behind: return `target`. Otherwise advance `dt·60` with a correction limited to ±8 % of the step, capped at `latest + 6`.

### 2.6 Tests, tool, deploy
- `test/netcode.test.js`: `harness(latencyMs, arenaId)` drives the real `createRoom` with a fake clock, `latencyMs/2` each way, its own replay predictor and a 1600 ms ping. Tests: `prediction stays within a few cm at 150 ms RTT in caldera|jungle` (25 s sprint/jump/dash; more than 100 samples; mean and max correction < 0.05 m) and `a stalled Quick Play renderer keeps its seat, network rooms still time out`.
- `tools/check-rooms.mjs` (`npm run test:rooms`, not in `npm test`): Vite dev server on 127.0.0.1:4169 + Playwright Chromium (`CHROMIUM_PATH`), `RTCPeerConnection` removed; four pages in one context import `/src/client/session.js` and play 1v1 and 2v2 over BroadcastChannel.
- `vercel.json`: one rewrite, `/(.*)` → `/index.html`. Static only; nothing serves `/rooms/*`.

## 3. Contracts & invariants
- **Time.** Tick = 1/60 s (`DT`); snapshots every 2 ticks; inputs sent 2 per message. The room uses `now()` only for differences.
- **Wire.** JSON objects. Positions and velocities in cm, angles in mrad, times in ms. Every transport is assumed reliable and ordered: inputs are sent once, events once, and the client ignores `state.n`.
- **Coordinates** (`math.js` L18–28). Y up; yaw 0 looks down −Z; forward = (−sin yaw, −cos yaw); `facing = atan2(dx, dz)` (model front +Z). Island ground y = 5, lava y = 0.
- **Determinism.** Prediction is exact only when both sides run the same `stepMovement`, `quantizeMover`, `quantize`, `CONFIG`, collision world and `modsFor` on the same quantised command. Only the own mover is predicted. The rest of the match is not reproducible: random seed (createRoom L71), `Math.random()` in `bots.js` L146.
- **Ordering.** A `lobby` with `phase: 'play'` and the lineup precedes the first `state` of every epoch. Round end emits `state` (`play`, with `result`), `state` (`result`, `until: 8000`), `lobby`. *(probed)*
- **Sequences.** `move` with a stale `epoch` is ignored. Seat `seq`/`ack` restart at 0 on every round, resume and un-pause; the client's `pred.seq` never resets.
- **Host.** Only slot 0 may change settings, bots, start, return to lobby. Host leave or host timeout closes the room.
- **Create.** `create` on a live code, or a join without it on an empty room, is rejected. P2P transports refuse guest messages carrying `create`.
- **Sharing.** The objects passed to `send` share `m`, `frames` and `events` across recipients: read-only.
- **Disconnect.** `disconnect(id)` is a no-op for unknown ids. The room never calls `drop` after a voluntary `leave`.

## 4. Seams for the overhaul

**A. Dedicated Node WebSocket server.** No server code exists.
- Environment-agnostic, import as is: `createRoom.js` and all of `src/shared/*` *(probed)*. They need global `crypto.getRandomValues` and type stripping for `game.config.ts` (native in this Node; the tests rely on it), or an esbuild bundle. `playback.js` is pure.
- Browser-bound: `roomWorker.js` (`self`); `transport.js` (`Peer`, `window.RTCPeerConnection`, `BroadcastChannel`, `Worker` + `import.meta.url`, `location`); `session.js` (imports transport, which fails in Node on the `peerjs` named import *(probed)*; `location.search` L20).
- To build:
  1. An HTTP + `ws` entry (`ws` is not installed). Route `/rooms/<CODE>` to match `useSocket`; validate with the `validCode` regex, moved to a shared module.
  2. `Map<code, room>`. `send = (id, d) => socket.send(JSON.stringify(d))`; `drop = id => socket.close()`; socket message → `room.input(id, JSON.parse(text))`; socket close → `room.disconnect(id)`.
  3. One timer calling `update()` on every room at 60 Hz or faster; pass a monotonic `now`.
  4. Delete rooms that are `'closed'`, or still `'empty'` after their first message.
  5. Checks the room leaves to the transport: frame size, JSON/object guard, first-message timeout, connections per room, stripping `hello.debug`, try/catch around `input`/`update`.
  6. Client: make `SERVER_MODE` a runtime option with a configurable URL. Reconnect, resume tokens and the `'server'` status label (`game.js` L237) already exist.
- Measured here: 0.14 ms per tick with 8 players (7 bots); `state` ≈ 1.0–1.3 KB, so ≈ 32 KB/s per client; `move` ≈ 105 bytes at 30/s.

**B. Other transports.** Anything returning `{send(m), stop(grace)}` and calling `onmessage`, `status`, `fail` plugs in at session L28. An unreliable channel additionally needs the client to honour `state.n`, reliable events, and resent inputs (the room already accepts 8 commands per `move` and skips known seqs).

**C. Animation and IK.** Inputs: `interpolate()` output for remote players, `selfRender()` + `S.pred.mv` for the own one. Own triggers: `onStep(ev)` with `jump, land, dash, mantle, slamStart, slamImpact, landVy`. Remote triggers: `state.events`. More per-player data means `packFrame` (`match.js` L793) + `FRAME_LEN` + `decodeFrame` + a `ROOM_VERSION` bump.

**D. Physics.** Client-only ragdolls need no protocol change. Anything that moves the own mover must stay inside `stepMovement`, which is replayed for every pending command on each snapshot. Server-only bodies need new arrays in `packMatch`/`decodeMatch`.

**E. Removable.** The PeerJS path and dependency if servers replace hosts; the BroadcastChannel path (then re-point `check-rooms.mjs`); the dead items in §5.

**F. Pinned by tests.**

| Change | Breaks |
|---|---|
| `createRoom` signature, `hello`/`start`/`move`/`ping` shapes, `state.{m.ph, epoch, seat, ack, me, frames[][10,11,17]}` | `netcode.test.js` (both prediction tests) |
| 6400 ms timeout, `localOnly` exemption | `netcode.test.js` "a stalled Quick Play renderer keeps its seat, network rooms still time out" |
| Movement/quantisation math, `MOVER_KEYS` order, queue handling, 30 Hz cadence | "prediction stays within a few cm at 150 ms RTT in …" |
| Round flow, `lobby.final` | `match.test.js` "a full bot match runs: 2 rounds, side swap, scoring, final result" |
| Bot fill, `settings` rules, seat order, reject text `/2 seats/` | `arenas.test.js` "1v1 through 4v4 retain the chosen arena, fill open slots, scale eggs and swap carriers", "only the host changes the arena or capacity, and shrinking cannot evict humans" |
| `playbackTick` numbers | `graphics.test.js` "remote playback advances smoothly between packets and rebases after stalls" |
| `openSession` surface (`table, code, send, view, me, close`) | `tools/check-rooms.mjs` |

## 5. Hazards
1. **A stalled online host kills the room.** After 6400 ms without host messages the room drops `'self'` (createRoom L268). The host transport never re-sends `hello` (`lost` returns for hosts, transport L99), so its next message is answered `reject 'Join the room first.'` (L146) and the session fails. *(probed at room level)* Long shader compiles or asset loads on the host make this more likely.
2. **Matches are fragile.** A voluntary leave (L220) or a disconnect longer than 15 s (L273) cancels the match for everyone. Tokens live in memory only, so a page reload loses the seat.
3. **Debug rooms over the network.** `hello` with `create`, `solo` and `debug` (L139) enables `dbg`, including a forced final score. *(probed)* Strip it on a server.
4. **Standing input delay.** `commands()` only discards when the queue exceeds `queueMax`; after one 300 ms hitch the queue stayed about 2 commands deeper for the rest of the round. *(probed)*
5. **Prediction runs while paused or reconnecting.** `flush` discards unsent commands but leaves them in `pending` (session L150); `view.lost` is never displayed; un-pause resets every `ack` (L116). Result: rubber-banding on resume.
6. **Events lead poses.** Events apply on arrival; remote poses are 100 ms behind. Event-triggered remote animation fires early.
7. **Backpressure drop** (transport L68) also loses that snapshot's events.
8. **Main-thread fallback inverts order.** `send` is deferred by a microtask, `drop` is synchronous (transport L21), so `reject`/`closed` never reach remote guests.
9. **A worker exception ends the room** ("The room stopped…", transport L33); the same exception in Node would end the process.
10. **Allocation hot spots.** `snapshot()` L246 (packing, per-recipient spread, one structured clone per recipient through `postMessage`); `applyState` (decoded objects and a new mover per snapshot); `interpolate` (one object per player per frame); `selfPlayer` (typed array per frame).
11. **Lobby quirks.** The ready-reset loop on team switch is a no-op (L156). *(probed)* Lobby bot counts are display only: `buildLineup` fills every empty seat (L52). *(probed)*
12. **Dead code.** `eventFX`, `round`, `floor` (L294); the `SERVER_MODE` branch; exports `validCode`, `LAG`, `SERVER_MODE`, `directAuthority`; `S.started`, `S.serverTick`, `view.roomPhase`, `view.lost`; `state.n`; `CONFIG.net.sendHz`; the session re-exports.
13. **Duplicated layouts.** `CD_KEYS` (session L11) against `match.js` L826; frame bits in `packFrame` against `decodeFrame`.
14. **Minor.** Default clock `Date.now()` is not monotonic; `stealTimes` are unrounded floats; `r` is client-reported (bounded by `maxRewind`); `?lag` adds fixed delay only, no jitter or loss.
15. **Desktop shell.** `?lag`, `?direct`, `?debug`, `useSocket` and the invite link read `location`. If the module Worker cannot be created the code silently uses the main-thread fallback, so the simulation shares the render thread (unverified in a desktop shell).
16. No quality-preset branches in these files.
