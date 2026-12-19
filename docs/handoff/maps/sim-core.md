# sim-core map: `src/shared/{game.config.ts, movement.js, collision.js, math.js, protocol.js}`, `test/movement.test.js`

Read completely at HEAD `a5cbd64`; `node --test` = 32 pass. *(probe)* = measured by running the real modules at 60 Hz from scripts outside the repo (`/tmp/claude-0/s/479615911962/scratchpad/simcore-probe/probe1.mjs` … `probe4.mjs`); *(by reading)* = inferred, not run. Callers in `match.js`, `session.js`, `players.js`, `game.js`, `createRoom.js` were read as needed.

## 1. Purpose & data flow

Five DOM-free ES modules shared by host authority, client prediction and tests. `movement` imports the other four; `collision` imports `math`; the rest import nothing. `game.config.ts` is the only TS (erasable `as const` + `export type`).

**Host tick, 60 Hz**: `roomWorker` `setInterval` → `createRoom.update()` (catch-up ≤ 30 steps) → `stepMatch(M, commands())` (match.js:107):
1. `commands()` (createRoom.js:228): one queued cmd per human seat; repeats `lastCmd` when dry, idle after 430 ms; queue > `net.queueMax` drops the oldest and ORs its new button edges into the next. Bots: `thinkBot()` (unquantized cmds).
2. Per player, seat order, `stepPlayer` (match.js:222): timers → life gates → `modsFor()` → `mods.faceAim = act===2 || windup>0` → **`stepMovement(mv, cmd, mods, W)`; `quantizeMover(mv)`** → events → lava kill (`mv.y < M.lava − 0.6`) → role actions → interact.
3. Projectiles, eggs, hazards (gust/slam/geyser call `knock()`), 16-tick position ring, phase clocks.
4. Every 2 ticks `snapshot()`: per recipient `{k:'state', n, epoch, phase, tick, until, events, lost, m, frames, result, seat, ack, me}` as JSON (8 players, quiet heist ≈ 1.1 kB *(probe)*).

**Client frame** (game.js:623): `predict()` (session.js:126; fixed-DT accumulator: `quantize(input.sample(emptyCmd()))` → `copyMover(mv→prev)` → `stepMovement` → `quantizeMover` → `onStep(events, cmd)`; sent in pairs as `{k:'move', epoch, seq, c:[packCmd…], r}`) → `interpolate()` (remote, `tickEst − 6` ticks) → `selfRender()` (lerp `prev→mv` + decaying `err`) → `views[me]` override → camera → `players.update(views)` → `pose()`.

**On snapshot** (session.js:68): `decodeFrame`×N, `decodePrivate` → `reconcile()`: drop acked cmds, copy server mover, replay pending with the *current* mods, fold the position delta into `err` (decay 10/s, snap > 3 m).

## 2. Per file

### game.config.ts
Exports `CONFIG` (22 groups, all gameplay tuning), `type Config`, `RISE_G = 2h/t² = 22.857`, `JUMP_V = 2h/t = 8`, `FALL_G = RISE_G·fallMul = 36.571`, `DT = 1/60`.

`CONFIG.move`:
- speed: `walk 4.5`, `sprint 7.5`, `accel 60`, `decel 50`, `airControl 0.35`, `knockAirControl 0.15`, `turnRate 720` °/s.
- jump: `jumpHeight 1.4`, `apexTime 0.35`, `fallMul 1.6`, `apexHangMul 0.6` under `apexHangVy 1.5`, `jumpCut 0.5`, `maxFall 25`, `coyote 0.12`, `buffer 0.12`.
- dash: `dashDist 5`, `dashTime 0.18`, `dashCd 3`, `dashCarryMul 1.5`.
- mantle: `mantleMin 0.6` (dead), `mantleAirMin 0.15`, `mantleMax 1.3`, `mantleSec 0.35`, `mantleMinVy −3`, `mantleReach 0.45`.
- capsule: `radius 0.4`, `height 1.8`, `stepHeight 0.35`, `snapDown 0.3`, `slopeLimitDeg 45` (unused), `maxSubstep 0.18`.
- stamina: `stamina 100`, `sprintDrain 18`, `staminaRegen 30`, `regenDelay 0.8`, `sprintRestart 20`.

Also read by movement: `down.crawlSpeed 1.1`, `hunter.slamLeapVy 9`, `hunter.slamDiveVy −24`. `net`: `tickHz 60, snapshotEvery 2, sendHz 30 (unused), interpDelay 0.1, maxRewind 0.2, queueMax 4, errorDecay 10, snapDistance 3`. `graphics.{low,medium,high,ultra}` (+ `shadowSpan`) is preset data only; no quality-preset branches exist in these six files.

### math.js
Re-exports 13 `Math` members (`sin` … `exp`); `TAU`, `DEG`, `clamp(x,a=0,b=1)`, `mix`, `wrap(a)` → (−π, π], `damp(a,b,k,dt)`, `approach`, `dist2`, `dist3`, `rng(seed)` (LCG closure), `fwdX/fwdZ(yaw)`, `aimDir(yaw,pitch)→{x,y,z}`, `facingOf(dx,dz)`, `yawToFacing(yaw)`. No importers: `TAU approach dist2 dist3 fwdX fwdZ facingOf yawToFacing`.

### protocol.js
- `BTN` bits 0–11 (values 1…2048): JUMP, SPRINT, DASH, FIRE, AIM, INTERACT, TOSS, PING, RELOAD, SLAM, CLAW, NET; `BTN_MASK 4095`.
- Enums, values in listed order from 0: `WEAPON` GLUE, SMOKE, GUST. `ROLE` STEALER, PROTECTOR, HUNTER. `LIFE` ALIVE, DOWNED, ELIMINATED, ESCAPED, RESPAWNING. `EGG` NEST, CARRIED, VAULT, DROPPED, TOSSED, EXTRACTED, SECURED, LOST, FLYBACK. `PHASE` PRE, HEIST, OVERTIME, ERUPTION, ESCAPE, END (+ `PHASE_NAME`). `FX` STUCK, BLIND, SLOW, STAGGER, ROOT, REVEAL, PROTECT; `FX_COUNT 7` (indices into `player.fx` / `player.imm`, seconds).
- **Command** `emptyCmd()` → `{seq, mx, my, yaw, pitch, b, w}`: `mx` right+, `my` forward+ (camera space, analog, length ≤ 1), `yaw/pitch` aim (rad), `b` held-button mask (consumers derive edges), `w` stealer weapon 0–2.
- `quantize(c)` (mutates): `mx,my` clamp ±1 → 0.01; `yaw` → 0.001 (not wrapped); `pitch` clamp ±1.5 → 0.001; `b &= 4095`; `w |= 0`.
- `packCmd(c)` → `[mx·100, my·100, yaw·1000, pitch·1000, b, w]`. `unpackCmd(a, seq)` → `null` unless 6 finite numbers; else quantized cmd with yaw wrapped, `w` clamped 0–2.
- **No snapshot/frame encoding here**: mover packing is `movement.js`, public frames `match.js:793 packFrame`, decoding `client/session.js`.

### collision.js
Solids (arena.js:11-18): `{id, t:'cyl'|'box'|'ramp', x, z, br, top, bottom, kind, only?}`; cyl `+r`; box/ramp `+hx, hz, rot, c, s`; ramp `+y0` (local z = −hz), `y1` (+hz). Local: `lx = dx·c − dz·s`, `lz = dx·s + dz·c`. `only:'def'` = vault-circle wall, solid only when `mods.blockVault` (Protectors in HEIST/OVERTIME).
- `buildWorld(arena)` → `{arena, solids, cells, stamp, seen: Uint32Array(solids.length)}`; 8 m cells × 18² (±72 m, clamped); needs only `arena.solids` with dense ids.
- `active(s, mods)`; `topAt(s, x, z, pad=0)` → top at a point or −∞.
- `groundHeight(world, x, z, maxY, mods)` → highest non-`only` top ≤ `maxY` over 5 samples (centre, ±0.25 m on world X/Z); −∞ over void.
- `groundSolid(world, x, z, maxY)` → solid under a point. `highestAt(world, x, z, mods)`.
- `pushOut(world, pos, r, feetY, headY, stepTol, mods)`: mutates `pos {x,z}`, ≤ 3 passes; wall iff active, `bottom < headY`, `top > feetY + stepTol`; returns shared `{x, z, hit}`.
- `raycast(world, ox,oy,oz, dx,dy,dz, maxT, mods)` → shared `{t, nx, ny, nz, solid}` | `null`; `t` in units of the direction vector; skips all `only` solids; broadphase = bounding square of the ray.
- `clearLine(world, a, b)` → bool. `near` exported, unused.
- Internal `forNear` (stamp dedupe), `rayCyl`, `rayBox` (sloped ramp top); scratch `push`, `hitOut`, `tmp`.

### movement.js
Exports `newMover(x=0,y=0,z=0,facing=0)` (starts `grounded:true`, `stamina:100`), `MOVER_KEYS` (33), `quantizeMover(m)` (27 numeric keys → 1e-4, in place), `packMover(m)` → 33 ints, `unpackMover(a, into)`, `copyMover(a, b)`, `defaultMods()`, `events`, `stepMovement(m, cmd, mods, world, dt=DT)` → `events`, `jumpDistance(speed, jumpMul=1)`. Module scratch: `events`, `pos`, `blockOut`; consts `AIR_STEP 0.15`, `Q 10000`.

| mover fields | meaning | owner `me[i]` (×1e4; booleans 0/1) | public frame |
|---|---|---|---|
| `x y z` | feet-centre position | 0–2 | f0–2 cm |
| `vx vy vz` | velocity | 3–5 | f3–5 cm/s |
| `facing` | body heading | 6 | f6 mrad |
| `grounded` | | 7 | flag 1 |
| `coyote buffer jumping` | timers; jump-cut armed | 8–10 | none |
| `dashT dashCd dashX dashZ airDash` | remaining, cooldown, unit dir, air dash spent | 11–15 | flag 4 |
| `mantleT mantleLen m0x m0y m0z m1x m1y m1z mdx mdz` | remaining/total, start, end, dir | 16–25 | flag 8 |
| `stagger knocked` | no-control s; airborne from a knock | 26, 27 | flags 16, 256 |
| `stamina regen exhausted` | 0–100, delay s, lockout | 28–30 | none |
| `slam` | 0 / 1 leap / 2 dive | 31 | flag 512 |
| `prevB` | last button mask | 32 raw | none |
| `sprinting landVy ground` | derived, **not serialized** | none | `sprinting` → flag 2 |

`me` tail (match.js:823): `[33–40]` cooldown ms `glue smoke gust tag claw blaster slam net`, `[41]` ammo, `[42]` reload ms, `[43–49]` fx ms, `[50–56]` imm ms.

**Mods** (`defaultMods()`; filled by `modsFor`, match.js:86): `frozen` (PRE/ERUPTION/END, dead lives, Hunter grace), `canMove` (not stuck/rooted), `canJump canMantle` (not stuck/downed), `canDash` (also not rooted), `canSprint` (not downed), `crawl` (downed), `speedMul` (carry 0.9 × slow 0.6), `jumpMul` (carry 0.85), `dashCdMul` (carry 1.5), `blockVault` (Protector in HEIST/OVERTIME), `canSlam` (Hunter, ESCAPE, cooldown ready), `faceAim` (host only).

**`stepMovement` order**
1. Clear event booleans (not `landVy`); `pressed = b & ~prevB`.
2. `dashCd`, `stagger` −dt; `buffer` = 0.12 on JUMP edge else −dt; `coyote` = 0.12 while grounded else −dt.
3. `frozen`: zero `vx vz dashT mantleT`, fall with `FALL_G`, `integrate`, return.
4. Mantle running: scripted lerp `m0→m1` (xz smoothstep; y ease-out done at 60 %), no collision; at end grounded, exit velocity `md·walk·0.6`; return.
5. Input → world: `wx = mx·cos yaw − my·sin yaw`, `wz = −mx·sin yaw − my·cos yaw`, magnitude `wl ≤ 1`; `control = stagger ≤ 0 && canMove`, else input zero.
6. Sprint: SPRINT held, `wl > 0.1`, `canSprint`, control, not `exhausted`/crawl, stamina > 0 (any direction, also airborne). Drain 18/s; at 0 `exhausted` until ≥ 20; regen 30/s after 0.8 s.
7. Dash start: DASH edge, `canDash`, control, not crawl, `dashCd ≤ 0`, `dashT ≤ 0`, grounded or `!airDash`. Direction = input, else facing. `dashT = 0.18`, `dashCd = 3·dashCdMul`, facing snaps, `slam = 0`.
8. Dashing: speed from `dashSpeed()` (smoothstep on top of exit speed `sprint·speedMul`), `vy = 0`, no gravity, jump/slam skipped. Otherwise: target = input × (`crawlSpeed` | `sprint` | `walk`)·`speedMul`; airborne with input, speed above target is kept; rate = (`accel` with input | `decel`) × (1 ground | 0.35 air | 0.15 knocked air); grounded with input: reversal ×1–1.4, otherwise ×√speedMul; `!canMove` grounded → instant stop. Jump (`buffer > 0 && (grounded || coyote > 0)`, `canJump`, control): `vy = JUMP_V·√jumpMul`. Slam (SLAM edge, `canSlam`): leap `vy = 9`, at `vy ≤ 1.5` dive `vy = −24`. Jump cut on release: `vy·=0.5` once. Gravity `RISE_G`/`FALL_G`, ×0.6 while `|vy| < 1.5`, clamp −25.
9. Facing: `wrap(yaw+π)` if `faceAim` or AIM/FIRE held; else velocity direction when speed > 0.6 and control; 12°/tick.
10. `integrate(…, (vy0+vy)/2)`: `n = ceil(max(|v_h|, |vyAvg|)·dt / 0.18)` substeps. Each: `tol = grounded ? 0.35 : 0.15`; move xz; `pushOut(pos, 0.4, y, y+1.8, tol)`; on hit remove into-wall velocity, record `blocked`; `ground = groundHeight(x, z, max(y, ny)+tol)`; **land / step-up** if `vy ≤ 0 && ny ≤ ground + 1e-4` (y snaps; first contact: `land`, `landVy = −vy`, clears `airDash`/`knocked`, slam → `slamImpact`); **snap-down** if grounded and `ground ≥ y − 0.3`; else airborne.
11. Blocked dash with speed < walk → `dashT = 0`.
12. Mantle trigger: blocked, airborne, not dashing, `canMantle`, control, `vy > −3`, `wl > 0.3`, `slam === 0`, input opposing the push (cos < −0.2) → `tryMantle`: probe 0.85 m ahead; `top = groundHeight(probe, y+1.3)`; needs `0.15 ≤ top−y ≤ 1.3` and `highestAt ≤ top+0.02` at probe and ±0.3 m sideways; duration `0.35·clamp(0.45+0.55·rise/1.3)` = 0.16–0.35 s; target = probe + 0.1 m.

`events` = `{jump, land, dash, mantle, slamStart, slamImpact, landVy}`.

Measured *(probe)*: held jump apex 1.42 m / 42 ticks, tap 0.50 m / 25 ticks; walk 0→4.5 in 5 ticks, stop 6; sprint reversal 6 ticks to zero, 14 to full reverse; dash 5.025 m, 11 ticks, peak 37.8 m/s, exit 10.9 m/s; sprint 5.57 s to exhaustion, 1.47 s lockout; `stepMovement` ≈ 3.5 µs, 40 m `raycast` ≈ 5 µs.

### Public frame and renderer view
`packFrame(p)` (match.js:793, `FRAME_LEN 21`) → `decodeFrame` (session.js:52):

| idx | wire | decoded |
|---|---|---|
| 0–2, 3–5 | cm, cm/s | `x y z`, `vx vy vz` |
| 6 | mrad | `facing` |
| 7, 8 | mrad | `yaw`, `pitch` (aim of last consumed cmd) |
| 9 | bits | `flags` → `grounded 1, sprint 2, dash 4, mantle 8, stagger 16, zone 32, protect 64, reloading 128, knocked 256, slam 512, reveal 1024, bot 2048` |
| 10, 11 | | `life`, `role` |
| 12, 13 | | `hp` (rounded), `weapon` |
| 14, 15 | | `act`, `inter` |
| 16 | % | `prog` 0–1 (interaction, else extraction) |
| 17 | | `egg` (id, −1 none) |
| 18 | ms | `timer` s = max(respawn, bleed) |
| 19 | bits | `fx` → `stuck 1, blind 2, slow 4, root 8, immGlue 16, immBlind 32` |
| 20 | ×10 | `stuckLeft` s |

- `interpolate()` lerps only `x y z facing yaw pitch` (teleport if > 4 m XZ or life changed); velocity and flags come from the newer snapshot.
- Local override (game.js:633): `x y z facing` from `selfRender`; `vx vy vz grounded sprint dash mantle` from the predicted mover; adds `mantleProgress` (0–1) and `ground`; `yaw pitch` = camera; `weapon` = input.
- `act`: 0 none, 1 Protector tag swing (0.45 s), 2 fire/gust/toss (0.3 s), 3 Hunter slam (1 s), 4 Hunter claw (0.35 s). `inter`: 0 none, 1 take nest egg, 2 pick up dropped egg, 3 revive, 4 execute, 5 secure. `life` 2/3/4 hidden, 1 crawls.
- Renderer: `mesh.position = (x,y,z)`, `mesh.rotation.y = facing`; aim twist = `wrap(yaw + π − facing)`.

### test/movement.test.js
Calls `stepMovement` directly with `{mx,my,yaw,pitch,b}` (unquantized, no `quantizeMover`) on `buildWorld(arena())` (caldera).

| test | pins |
|---|---|
| `04 §2 derived jump numbers` | `JUMP_V = 8`, `RISE_G ≈ 22.857`, `jumpDistance(7.5) ≈ 4.7`, `(4.5) ≈ 2.8` (±0.05) |
| `jump apex ≈ 1.4 m (plus apex hang), coyote and buffer windows` | held apex in (1.38, 1.5); JUMP pressed < 0.25 m above ground fires on landing |
| `coyote time: jump right after running off a ledge` | jump accepted the tick after leaving the altar |
| `dash covers 5 m in 0.18 s and has a 3 s cooldown` | 11 ticks → 5 ± 0.12 m; `dashCd ≈ 3 − 11/60` ± 0.02 |
| `sprint reaches 7.5 m/s in ~0.12 s and stamina drains 18/s` | ≥ 7.49 m/s within 0.15 s; stamina ± 1.5 |
| `mantle: jumping into the 1.5 m altar edge climbs onto it` | `events.mantle`; ends `y = 7.5 ± 0.01`, grounded |
| `no sliding on slopes when idle` | drift < 1e-6 over 120 ticks on a ramp |
| `rails block walking off the main bridge; stuck stops movement` | 0.6 m rail blocks a grounded sprint, `y === 5`; `canMove:false` → no displacement |
| `dash speed peaks mid-stride and a head-on collision stops it` | speed[5] > speed[0], speed[10]; 5 ± 0.05 m; into a rail `dashT === 0`, `abs(x) < 1.31`, `abs(vx) < 0.01` |

## 3. Contracts & invariants
- Units m, s, rad (config angles in degrees). Y up, north −Z. `yaw 0` looks −Z: forward `(−sin yaw, −cos yaw)`, right `(cos yaw, −sin yaw)`, pitch + up. `facing = atan2(dx, dz)` (model front +Z); a body facing the aim has `facing = yaw + π`.
- Capsule = feet at `y`, radius 0.4, height 1.8; collision is 2D circle vs footprint plus vertical interval tests. Ground contact uses the ±0.25 m plus-shaped samples, not the radius.
- Determinism: fixed `DT` (the `dt` argument is never passed; substeps and the dash curve depend on it); `state' = quantizeMover(stepMovement(state, quantize(cmd), mods))` on both sides; edge state (`prevB`) lives in the mover; no RNG or clock. `events`, `pushOut` and `raycast` results are shared scratch: consume before the next call (`events.landVy` is stale unless `land`, movement.js:59).
- Mods are an input: host derives them from authoritative player state; client from the last snapshot (`selfPlayer`, fx aged locally).
- Host-side writers of mover state outside the controller: `spawn` (new mover, keeps stamina), `knock` (match.js:485: sets `vx vz`, `vy = max`, `grounded=false`, `knocked=true`, clears dash/mantle/slam, `stagger = max`), `applyFx(STUCK)` (`dashT=0`, horizontal ×0.2), `down`, `lavaDeath`, `debugOp`. None re-quantizes (live value vs snapshot differ by up to 5e-5).
- Gameplay also reads the mover: `dashT > 0` dodges glue/smoke (match.js:406); `stagger`/`mantleT` gate actions (match.js:267).
- World is immutable after `buildWorld`; one cached instance per arena per process (match.js:12-17).
- Wire: `ROOM_VERSION 8` (createRoom.js:6); states whose frames are not length 21 are dropped (session.js:69); a P2P host closes peers sending over 1200 chars (transport.js:177); max `move` ≈ 300.

## 4. Seams for the overhaul
- **Animation graph + IK.** Replace `pose(rig, state, t, dt)` (characterModel.js:197), fed by `players.js:140` from the view object above. Keep it capsule-driven, not root-motion: the controller reaches walk speed in 83 ms, reverses a full sprint in 0.23 s, sprints 7.5 m/s backwards while aiming and dashes at 37.8 m/s, so clips need speed/stride warping (weightier tuning means changing `accel/decel`, which fails the sprint test in §2). One-shot triggers: local = `stepMovement` events via `predict(..., onStep)` (game.js:456); remote = flag transitions in interpolated views. Host `events` (`jump`, `land` only if `landVy > 6`, `dash`, `mantle`, `slamStart`, `slam`) are handled on arrival (game.js:303), about 100 ms ahead of the interpolated pose. Not available for remote players: mantle progress/duration/ledge height (players.js:125 assumes 0.35 s), input intent, stamina, `ground`. To add: append to `packFrame`, bump `FRAME_LEN`, extend `decodeFrame`, bump `ROOM_VERSION`. Append only: `test/netcode.test.js` "prediction stays within a few cm at 150 ms RTT in caldera/jungle" reads `f[10] f[11] f[17]` and `me.slice(0, MOVER_KEYS.length)`. New mover fields: append to `newMover` + `MOVER_KEYS` (type inferred at movement.js:42).
- **Root/IK.** `y` snaps up ≤ 0.35 m and down ≤ 0.3 m in one tick and rides 6–8 cm above ramp surfaces *(probe)*; smooth the visual root and plant feet with `groundSolid`/`topAt` (as characterModel.js:278) or render-mesh raycasts.
- **Physics.** Keep gameplay on the kinematic capsule. Ragdolls: client cosmetic, seeded from frame velocity on `life` change, `knocked`, `stagger`. `knock()` is the single authoritative impulse entry. Props: the world cannot take dynamic solids (cells and `seen` sized at build); run a separate physics world and build its static colliders from `arena.solids` (cyl, oriented box, wedge).
- **Backend.** `src/shared` + `createRoom(code, send, drop, now, opts)` already run headless in Node 22 (the tests do it; `game.config.ts` needs type-stripping or a bundler); wire is JSON.
- **Input.** A gamepad only has to produce `{mx,my,yaw,pitch,b,w}`; analog magnitude scales speed. A 13th button needs `BTN_MASK` and `ROOM_VERSION` bumps.
- **Other pins.** `test/arenas.test.js` "all arenas have connected routes, supported spawns and continuous causeways" (`groundHeight(W, x, z, 20) === spawn.y`, `world(id).arena === arena(id)`) and "a glancing toss rebounds across the rail normal and retains forward speed" (exact `raycast` normal; `t` as a fraction of an unnormalized direction). `test/graphics.test.js` "landing camera stays stable through 100 ms frames" and "the gait follows local velocity and the planted feet adapt to a step" (`buildWorld({solids})` with bare solids, `groundSolid`/`topAt`); "resolution limits both pixel count and device pixel ratio" (`CONFIG.graphics.low`).
- **Deletable.** `near` export, `FX.STAGGER`, `WEAPON`, `PHASE_NAME`, the eight unused math helpers, the `mods` parameter of `raycast`/`groundHeight`, the dead tunables in hazard 6.

## 5. Hazards
1. **Yaw seam** protocol.js:27 vs :36. Client `quantize` does not wrap, host `unpackCmd` wraps then rounds: client yaw 3.142 becomes −3.141 on the host (1.85e-4 rad apart). Hit whenever `|yaw|` is within 0.0005 of π, i.e. looking along +Z, the camera default (camera.js:11). 1.2 mm divergence in 20 sprint ticks *(probe)*.
2. **Frozen lives are stepped on the client only.** Host returns before `stepMovement` for RESPAWNING/ELIMINATED/ESCAPED (match.js:240-245); client `predict` keeps running the frozen branch (movement.js:67), which still applies gravity. After a lava death the predicted self sits 5.0 m (40 ms RTT) to 7.5 m (150 ms) below the server position for the whole respawn timer *(probe emulating session.js against a real debug room)*; the respawn camera follows it (game.js:664).
3. **Host-only `faceAim`** (match.js:253) is not reproduced by `predMods` (session.js:103): local `facing` mispredicts for up to 0.3 s after a tap-fire or toss, and an idle dash in that window uses a different direction *(by reading)*.
4. **Unserialized derived fields.** After a reconcile with no pending cmds, `sprinting=false`, `ground=0`, `landVy=0` until the next fixed step (session.js:112) *(probe)*, so the local view can flicker for a frame above 60 fps *(by reading)*. `m.ground` is −∞ over the void (movement.js:248) and `players.js:159,174` use `v.ground ?? v.y`.
5. **No ceilings, no player–player collision.** Nothing stops upward motion; a solid whose `bottom` lies between feet and head ejects sideways along its shallowest axis (collision.js:80, 95-97). Roofs, arches and interiors will break.
6. **Dead or misleading tunables.** `mantleMin` (movement.js:201 is only reached airborne, :189); `slopeLimitDeg`; `net.sendHz` (session.js:143 hard-codes pairs). `jumpDistance()` ignores apex hang: real sprint jump is 5.25 m vs 4.70 *(probe)*. Air momentum is kept (movement.js:135-138): dash then jump travels 6.8 m *(probe)*. `gust.knockback 6` yields about 4.0 m *(probe)*: match.js:469 assumes drag-free flight, movement.js:139 brakes knocked air travel at 7.5 m/s².
7. **Derived constants are computed at import** (game.config.ts:131-134): runtime edits to `jumpHeight`, `apexTime`, `fallMul`, `tickHz` do nothing.
8. **Allocation and hot loops.** `rayBox` builds a 6×4 array per box per ray (collision.js:152-154); a closure per `forNear` call (collision.js:46, 58, 64, 78, 113); four arrays per `tryMantle` (movement.js:204); `decodeFrame`/`interpolate` build a 40-field object per player per snapshot/frame (session.js:52, 173). Loops: `integrate` substeps (1 at run speed, 4 mid-dash); client replay of pending cmds per snapshot; `raycast` scans every solid in the ray's bounding square.
9. **Dedupe stamp.** `world.stamp` (Number) vs `seen` (`Uint32Array`, collision.js:13, 20): after 2³² `forNear` calls on a cached world, or for ids ≥ `solids.length`, dedupe silently stops (duplicate visits, same results).
10. **Ray gaps.** `rayCyl` has no bottom cap and rays starting inside a solid miss it (collision.js:123-145, 163). `raycast` ignores `mods`, so role walls never block rays (:114); `groundHeight` :47 reduces to `if (s.only) return`.
11. **Mantle path is unchecked.** No collision during the scripted move; the end point (0.95 m ahead) is only tested by `highestAt` at 0.85 m and ±0.3 m, so it can overlap a wall and pop out next tick *(by reading)*.
