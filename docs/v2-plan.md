# Steal the Egg v2 — rebuild plan

## 1. Current multiplayer map (kept as is)

| Piece | Where (v1) | What it does |
|---|---|---|
| Transport | `connectRoom()` in `src/engine/mountGame.js` | PeerJS WebRTC data channel (JSON), BroadcastChannel for tabs in the same browser, optional WebSocket `SERVER_MODE`. Retries, heartbeats (`ping`/`pong`), reconnect within 15 s. |
| Host authority runner | `directAuthority()` in `src/engine/mountGame.js` + `src/engine/roomWorker.js` | Runs `createRoom()` in a module Worker on the host (falls back to the main thread). Relays `(to, data)` and `drop`. |
| Room / lobby / join | `src/engine/createRoom.js` | Seats + resume tokens, `hello → welcome`, `lobby` table, `ready`, `settings`, `start`, `leave`, `lobby` (back to room), disconnect pause, rate limits, 60 Hz sim, `state` snapshots with per-seat input `ack`. |
| Client session | `openRoom()`, `incoming()`, `sendControl()`, `syncState()` in `mountGame.js` | Opens a room, validates messages, sends `move` at 30 Hz, applies `state`. |
| Hosting | Vercel static site (`vercel.json`) | No server. Rooms live in the host's tab. |

### Message protocol (unchanged names, extended payloads)
| Message | v1 | v2 change |
|---|---|---|
| `hello` / `welcome` / `reject` / `closed` | join + resume | `ROOM_VERSION` 6 → 7, no other change |
| `lobby` | seat table | Seats gain `team` (`A`/`B`); table gains `bots` (difficulty) |
| `ready`, `settings`, `start`, `leave`, `ping`/`pong` | same | `settings` carries bot difficulty and sudden-death toggle |
| `move` | `{epoch, seq, dx, dz, jump, tag, …}` | Adds `c`: the fixed-tick input commands since the last send (`[mx,my,yaw,pitch,buttons,weapon]`), plus `r` (client RTT) for lag compensation. Fire, interact, toss, ping and abilities are button bits, like v1's `jump`/`tag`. |
| `state` | `frames`, `eggs`, `events`, `result` | `frames` carry the v2 player state; adds `m` (match state: phase, eggs, projectiles, zones, lava) and `me` (recipient-only movement state for reconciliation). Per-recipient sends reuse v1's Arcade `spy` pattern. |
| new `team` | — | Lobby team pick (extends the `ready` pattern). |
| new `pick` | — | Pre-round vault pick (05-tech §5 `select_vault`). |
| new `bot` | — | Host adds/removes a bot in a seat. |

## 2. Files touched and why

| File | Action | Why |
|---|---|---|
| `src/engine/transport.js` | **new, moved verbatim** | `connectRoom` + `directAuthority` lifted out of `mountGame.js` without logic changes (only a debug latency simulator hook for testing at 150 ms). |
| `src/engine/createRoom.js` | edit | Keep lifecycle; swap Classic/Rush/Arcade/Blitz sims for `shared/match.js`; 8 seats with teams; input command queue; 30 Hz snapshots. |
| `src/engine/roomWorker.js` | unchanged | — |
| `src/engine/mountGame.js` + v1 modules (`arcade*`, `bubble*`, `rush`, `push`, `classicAI`, `radar`, `rewards`, `roundedBox`) | **deleted** | Old modes + push removed (05-tech §7). Character builder moved to `client/characterModel.js`. |
| `src/shared/*` | new | `game.config.ts`, arena, collision, movement, match, bots, nav, protocol. Same code runs in the host worker and in the client (prediction). |
| `src/client/*` | new | Renderer, world, characters, FX, camera, input, audio, HUD, game loop. |
| `src/ui/*`, `src/App.jsx`, `src/styles/game.css` | rewrite | New screens + HUD. |
| `test/*` | replace | v1 mode tests removed with the modes; new movement / match / protocol tests. |

## 3. Milestones (07-roadmap was not attached; derived from 02–06)
- **M0** cleanup + structure + config
- **M1** arena + movement + camera
- **M2** netcode (prediction, reconciliation, interpolation, lag sim), lobby teams + bots
- **M3** Phase 1 Heist
- **M4** Eruption + Phase 2 Escape
- **M5** full match flow, scoring, sudden death, bot AI
- **M6** visuals + audio
- **M7** UI, mobile, settings, performance, QA

## 4. Rules derived where 01-core-gameplay.md was missing
Documented in `src/shared/game.config.ts` comments and README:
scoring (1 per egg stolen, 2 per egg extracted), zone schedule, sudden death,
Phase 2 lava = elimination for Stealers, interact-hold for execute/secure.
