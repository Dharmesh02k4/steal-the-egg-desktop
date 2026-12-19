# Map: match.js, bots.js, arena.js, arenas.js and their tests

Repo `/home/user/steal-the-egg` (a5cbd64). ✔probe: verified by execution. `npm test`: 32 pass. Units: metres, seconds, radians, HP. Refs are `file:line` in `src/shared/` unless prefixed.

## 1. Purpose & data flow

- `src/shared/*`: the DOM-free simulation, run by host (authority) and client (prediction, aim, collision queries).
- Host: `engine/roomWorker.js` calls `createRoom.update()` at 60 Hz (`engine/createRoom.js:263`): up to 30 catch-up `stepMatch(match, commands())`, then `snapshot()` every second tick or on a result. Per human: `{k:'state', n, epoch, phase, tick, until, events, lost, m: packMatch(M), frames: M.players.map(packFrame), result, seat, ack, me: packPrivate(p)}`. `M.events` is drained into each snapshot (`createRoom.js:249`); every human receives every event, over reliable JSON.
- `stepMatch` (match.js:107), in order: `tick++`, `M.t += DT`; bots `p.cmd = thinkBot(M,p,W)`, humans `cmds[seat]` (last cmd latched if absent); `stepPlayer` in seat order; `stepProjectiles`; `stepEggs`; `stepHazards` (zones, heal, lava dps, puddles, geysers); `record` (rewind ring); phase clock; returns `M.result`.
- `stepPlayer` (match.js:222), in order: timers (fx, imm, cooldowns, act); respawn; bleed-out; `modsFor`; `stepMovement` and `quantizeMover`; movement events; lava kill; if playing and not frozen: role actions, ping, `interact` (incl. auto-extraction).
- Client: `client/session.js` decodes snapshots into `S.view`; `client/game.js:377 handleEvents` is the only event dispatcher (audio/VFX/HUD), run on snapshot arrival. Prediction uses `modsFor` + `stepMovement`; cosmetic shots use `aimFrom`.
- Arena: `arena(id)` (cached) feeds collision (`collision.js buildWorld(layout)`: 8 m grid over `layout.solids`), bots (`layout.nav`), rendering (`client/world.js:263` switch on `solid.kind`; `biomes.js`; `contactMap`) and the minimap (background: top-down ortho render of the built scene, `client/game.js:125`, ±60 m; markers from `A.vaults`/`A.isles`).

## 2. Per file

### arenas.js
Exports `ARENAS`, `arenaSpec(id)` (unknown id: `ARENAS[0]`, jungle), `SIZES = [1,2,3,4]`.

```
id        name              width  paths    ramps    gap
jungle    Emerald Jungle    5      0,2      0,2      1.4
caldera   Caldera Nest      4      –        0,2      1.8
frost     Glacier Crown     4.6    1,3      1,3      2
oasis     Sunken Oasis      5.8    0,1,2,3  1,3      1.6
cedar     Cedar Highlands   4.3    0,3      0,1,2,3  1.3
amethyst  Amethyst Rift     5.6    2        1,3      2.1
dunes     Red Rock Canyon   5.2    –        0,1,2,3  1.2
lagoon    Coral Lagoon      4      1,2      0,2      1.6
autumn    Amber Vale        4.8    0,1      1,3      1.9
eclipse   Obsidian Eclipse  6      3        0,2      2.2
mist      Cloud Forest      4.2    0,1,3    0,2      1.5
bloom     Blossom Summit    5.4    1,3      0,1,2,3  1.7
```

Only four parameters vary. `width`: main-bridge width (causeway half-width 0.34·width); `paths`: diagonals (0 NE, 1 SE, 2 SW, 3 NW) whose stepping stones become a rail-less causeway; `ramps`: diagonals with an altar ramp; `gap`: rope-bridge plank gap. Every non-caldera arena also gets 20 `trunk` colliders (arena.js:141), which the renderer must cover in every biome. Biome look: keyed by `spec.id` in `client/biomes.js habitats`.

### arena.js
Exports `buildArena(id='caldera')` (fresh layout) and `arena(id='caldera')` (cached per spec id). Module state: `nextId`, `layouts` Map.

Solid record, the one structure shared by collision and rendering:
- cyl `{id, t:'cyl', x, z, r, top, bottom, kind, br}`
- box `{id, t:'box', x, z, hx, hz, rot, c, s, top, bottom, kind, br}`; local +Z = world `(sin rot, cos rot)`, so `rot` equals three.js `rotation.y`.
- ramp: box plus `{t:'ramp', y0, y1}` (y0 at local z=−hz).
- Extras: `seed` (visual variation; may be fractional or negative), `only:'def'` + `invisible:true` (vaultCircle: blocks Protectors while `mods.blockVault`; raycasts and ground queries ignore it), `rope` (planks: `ropes` index), `base`/`height` (trunk), `hard`, `vault`.
- 19 kinds: island, tier, altar, stairs, pedestal, boulder, pillar, vaultDeck, vaultCircle, crate, ruin, bridge, rail, bridgePillar, walkway, stone, ledge, trunk, planks. 163 solids (caldera) to 185 (dunes) ✔probe.

Geometry (ground y 5, lava 0): Nest r 18, tier 2 r 11 at y 6, altar r 4.5 at 7.5; stair ramps at the cardinals, altar ramps per `spec.ramps`; vaults 48 m N/E/S/W (deck 20×16, 5 crates, 2 ruins, protector-only circle r 3); main bridges with 0.6 m rails at ±(width/2−0.15); isles 48 m on the diagonals (r 6.5 plus two lobes, low walkway y 1.2, three step stones, high ledge y 7, geyser vent); 8 rope bridges of two plank boxes split by `gap`; per diagonal 5 stones r 0.95 (tops 5–5.8) or a causeway (top 4.96).

Returns `{spec, solids, nav, vaults[4], isles[4], ropes[8], stoneRoutes[4], eggSpots[4], protectorSpawns[4], altar:{x,y:7.5,z,r,node}, tier2:6, bounds:70}`:
- vault `{id, name:'N'|'E'|'S'|'W', x, z, dir, tan, rot, spawns:[{x,y,z,facing}×4], circleR, bridgeA, bridgeB, node, sideNodes}`; `node` is an id, `sideNodes` are node objects.
- isle `{id, name:'NE'…, x, z, dir, side, r, geyser:{x,y,z,phase:i*5}, highLedge, walkway, steps, node}`.
- rope `{a, b, g1, g2, vault, isle, dir}`; eggSpot `{x, y:7.8, z}`; protectorSpawn `{x, y:7.5, z, facing}`.
- nav `{nodes:[{id, x, y, z, tag, links:[{to, type:'walk'|'jump'}]}], add()}`; undirected, 117–141 nodes. Tags: altar, egg, altarTop, altarFoot, tier2×16 (r 9.6), tier1×16 (r 13.4), stairTop, stairFoot, bridgeNest, bridgeMid, bridgeVault, vault, vaultSide, isle, rope, gap (jump link across the plank gap), stoneStart, stone (jump links), stoneEnd.

### match.js
Module state: `worlds` WeakMap, `TICK_REF`, `HIST` (16), `SPEC`, `TYPE_ID`.

Exports:
- `world(id)`: collision world `{arena, solids, cells, stamp, seen}`.
- `createMatch({seats, arenaId, round=0, stealerTeam='A', score={A:0,B:0}, suddenDeath=false, seed=1, difficulty=1})`: `M`; `seats[i]`: `{seat, name, team:'A'|'B', bot, look, vault?}`.
- `stepMatch(M, cmds)`: `M.result|null`; `cmds[seat]`: `{seq, mx, my, yaw, pitch, b, w}`.
- `pickVault(M, seat, vault)`: PRE only, Stealers, 0–3.
- `modsFor(p, phase, t, slamReady)`: reads only `p.egg, p.fx, p.life, p.role`.
- `muzzle(p, yaw)`, `cameraOrigin(p, cmd)`, `aimFrom(W, p, cmd)`: `{o, d}`.
- `applyFx(M, p, fx, dur, source)`: bool; `damage(M, p, amount, src, kind)`: bool.
- `packFrame`, `FRAME_LEN` (21), `packPrivate`, `packMatch`, `statsOf`, `stealers`, `defenders`, `isEnemy`, `phaseLength`, `PROJ_TYPES`, `TYPE_ID`, `debugOp(M, seat, o)` (ops phase, time, hold, pos, fx, hp, role, stickAll, egg, others).

State shapes:
- `M`: `layout, phase, t, tick, round, stealerTeam, score, suddenDeath, difficulty, heistLen, players, eggs, proj, clouds, puddles, zones, extraction, lava, lavaRiseAt, geysers, events, rng, result, nextId, stolen, stealTimes, lastStand, released, flags`.
- Player: `seat, name, team, bot, look, role, life, hp, mv, cmd, fx[7], imm[7], cd{glue,smoke,gust,tag,claw,blaster,slam,net}, ammo, reload, weapon, egg, vault, respawn, bleed, inter{kind,target,t,need}, act, actT, windup, hist, rtt, zone, extractT, lastAttacker, stats{steal,extract,bust,down,execute,secure,revive,hit,damage}, brain, prevB`.
- Egg: `id, state, x, y, z, vx, vy, vz, carrier, vault, t, fx, fy, fz, thrower, prog`.
- Zone `{kind: 0 isle/1 vault, idx, x, z, r:7, opensAt, closesAt, state: 0 pending/1 open/2 closing/3 closed}`; extraction `{isle, at, x, z, warned, arrived}`; result `{stolen, extracted, reason, stealerTeam, points, stealTimes}`.

Phases in order: PRE 0 (8 s, frozen, vault pick); HEIST 1 (150 s, 60 s in sudden death, ends early when every egg is vaulted); OVERTIME 2 (≤15 s while an egg is carried or tossed); `endHeist` (nothing stolen or sudden death: END); ERUPTION 3 (10 s, frozen: Protectors become Hunters, all respawn, each vault egg goes to a Stealer, nest eggs → LOST); ESCAPE 4 (180 s); END 5. `M.t`: seconds in phase; `M.tick`: ticks since creation. Stealers spawn at `vaults[p.vault].spawns` (default `seat%4`), defenders at `protectorSpawns`.

`modsFor`: `frozen` in PRE, ERUPTION and END, for RESPAWNING, ELIMINATED and ESCAPED players, and for Hunters during the first 5 s of ESCAPE; `crawl` when DOWNED; carrying gives speed ×0.9, jump ×0.85, dash cooldown ×1.5; SLOW gives speed ×0.6; `blockVault` for Protectors in HEIST/OVERTIME; `canSlam` for Hunters in ESCAPE.

ESCAPE timeline ✔probe: Hunters released at 5; zones open–close at 0–50, 40–95, 85–140, 130–180 (warning 10 s before closing); extraction warning 80, skyship 90 (radius 3.5, stand 3 s); lava warning 125, rise at 135 (+1.5 m over 6 s, 15 dps below the surface, kill plane at lava−0.6). Schedule (match.js:177): shuffle the isles; zones 0–1 are the first two, extraction the third, zone 2 a vault beside the second isle, zone 3 a vault beside the extraction isle. The round ends early when no Stealer is alive or downed, or no egg is carried, dropped or tossed. Zones heal 20 HP/s. Geysers: one per isle, 20 s period offset 5 s each, keyed to `M.tick`, 1.5 s telegraph, launch vy 13 within r 2, 40 damage to Stealers in ESCAPE.

Events `[kind, …ints]` (55 kinds; positions ×10, so decimetres, coarse for decals; normals ×100):
- `[seat]`: jump, dash, mantle, slamStart, respawn, swing, whiff, claw, reload, alarm, safe, escaped, lastStand.
- `land [seat, vy]` (only vy>6; a normal jump gives 10); `slam`, `ping`, `lava` `[seat, x, y, z]`.
- `fire [seat, type]`, type 0 glue, 1 smoke, 2 ember, 3 net, 9 gust; `impact [type, x, y, z, nx, ny, nz]` (no seat).
- `fx [victim, fxSlot, source|-1]`; `immune [seat, fxSlot]`; `gusted [victim, shooter]`; `bust [victim, tagger]`; `dmg [victim, amount, source|-1, isLava]` (lava throttled to every 20th tick); `down [victim, source|-1]`; `elim [seat, source|-1]`; `revive [revived, reviver]`; `execute [victim, hunter]`.
- Eggs: `pickup [egg, seat, kind 1 nest/2 dropped]`, `deposit [egg, seat, vault]`; `toss`, `drop`, `catch`, `intercept`, `recover`, `secure`, `extract` `[egg, seat]`; `flyback`, `eggHome`, `eggLand`, `eggLost` `[egg]`.
- Flow: `phase [id]` (not emitted for END); `overtime`, `eruption`, `released`, `lavaWarn`, `lavaRise`, `roundEnd` `[]`; `zoneOpen`, `zoneWarn`, `zoneClose` `[zoneIndex]`; `extractionWarn`, `extractionArrive`, `geyserWarn`, `geyser` `[isleIndex]`.
- Emitted but unhandled by the client: phase, eruption, drop, eggLand, eggHome, respawn, whiff, zoneClose.

Weapons:
- Stealer (`cmd.w`; FIRE is level-triggered): glue (28 m/s, g 9.8, cd 15; direct or ≤1.7 m splash: STUCK 10 s Heist, 6 s Escape; a miss leaves a 5 s puddle that slows defenders); smoke (35 m/s, cd 18; cloud r 5 for 7 s; direct hit: BLIND 5/4 s); gust (hitscan 40° cone, range 6, cd 9, knock vy 9.6, vh 8, stagger 0.5 s); TOSS throws the egg at 12.96 m/s.
- Protector: tag (windup 0.15 s, cd 0.8, range 2.2 or 1.2 while stuck, 120° arc, LOS) → bust: egg flies home, victim respawns after 5 s. Snare net is disabled in config.
- Hunter: ember (45 m/s, 18 direct, 9 splash, mag 8, interval 0.4, reload 1.6), claw 25 (cd 0.8), slam 30 plus knock within r 4 (cd 12), hold 2 s to execute or secure a dropped egg.
- `damage()` lands only on ALIVE Stealers in ESCAPE who are neither protected nor in a zone. Dashing dodges glue and smoke. Lag compensation: projectiles fast-forward ≤0.1 s; gust and melee rewind targets 6–12 ticks (0 for bots).

Status slots: STUCK 0, BLIND 1, SLOW 2, STAGGER 3 (unused), ROOT 4, REVEAL 5 (3 s after a nest pickup), PROTECT 6 (2 s spawn shield). The same effect never stacks; when STUCK, BLIND or ROOT expires it grants 5, 3 or 3 s of immunity.

Life: ALIVE 0, DOWNED 1 (crawl, 15 s bleed, revive 3 s or 1.5 s in a zone → 40 HP), ELIMINATED 2, ESCAPED 3, RESPAWNING 4.

Egg states: NEST 0 → (hold 1.2 s within 1.6 m) CARRIED 1 → walk into any vault circle → VAULT 2 (+1). CARRIED → TOSSED 4 (gravity 12, 30% wall restitution) → DROPPED 3 (Stealer re-takes with a 0.6 s hold) or caught within 1.3 m. In the Heist a bust, a Protector touch or lava sends it to FLYBACK 8 (1.2 s arc) → NEST. In Escape: beam → EXTRACTED 5 (+2); Hunter hold → SECURED 6; lava or timeout → LOST 7. Egg count equals the number of Stealers.

Scoring: `M.score[stealerTeam]` +1 at deposit (match.js:636), +2 at extraction (:749). `createRoom` carries the score across 2 rounds with a side swap; a tie leads to sudden-death halves, broken by eggs then lower total `stealTimes`.

Wire:
- Frame: `[x,y,z,vx,vy,vz]×100, facing, yaw, pitch ×1000, flags, life, role, hp, weapon, act, inter.kind, progress%, egg, respawn|bleed ms, fxBits, stuck×10`.
- Flags: 1 grounded, 2 sprint, 4 dash, 8 mantle, 16 stagger, 32 zone, 64 protect, 128 reload, 256 knocked, 512 slam, 1024 reveal, 2048 bot. fxBits: 1 stuck, 2 blind, 4 slow, 8 root, 16 glue-immune, 32 blind-immune.
- `act`: 1 tag (0.45 s), 2 fire/toss (0.3), 3 slam (1.0), 4 claw (0.35). `inter.kind`: 1 take, 2 pick up, 3 revive, 4 execute, 5 secure.
- `packPrivate` (57): 33 `MOVER_KEYS`, 8 cooldowns in `cd` order (ms), ammo, reload, 7 fx, 7 imm.
- `packMatch`: `{ph, t, len, rd, sd, st, sc, tick, eg:[[state,x,y,z,carrier,vault,flyback%]], pr:[[id,type,x,y,z,vx,vy,vz,owner]], cl, pd:[[x,y,z,ms]], zn:[[kind,idx,opensAt,closesAt,state]], ex:[isle,at]|null, lv, st2}`; positions ×100.

### bots.js
Export `thinkBot(M, p, W)` → cmd. Brain `p.brain`: `{difficulty, react, t, path, idx, repath, goalKey, prev, stuckT, sx, sz, jumpHold, pause, shots}`. A role planner (`stealerHeist`, `stealerEscape`, `protector`, `hunter`) returns `{goal, near, avoidStones, sprint, aim, fire, interact, dash, slam, claw, reload, weapon}`. `steer` runs A* over `nav.nodes` (replan every 1.2–1.6 s while grounded, pure pursuit along the segment, jump at edges and rises, air-steer onto stones, stuck → jump and skip a node). A* cost: distance + |dy|; plank-gap jumps ×1.3, stone jumps ×1.6, or ×50 when carrying, `avoidStones` or difficulty < 2. Perception reads authoritative state, gated by `clearLine`, smoke clouds, reaction time and aim wobble from `CONFIG.bots`. `aimAt` iterates `cameraOrigin` so the crosshair ray passes through the target.

## 3. Contracts & invariants
- Y up, north −Z, east +X, arena centred on the origin. Yaw 0 looks down −Z; forward is (−sin yaw, −cos yaw); character `facing = atan2(dx, dz)`.
- `M.players[i].seat === i` and `M.eggs[i].id === i` are assumed by the client (`M.frames[seat]`), `createRoom` and the tests. `solid.id === index` in `solids`; boxes need `c`, `s`, `br`.
- Layout: spawns satisfy `groundHeight(W, x, z, 20) === y` exactly; the nav graph is fully connected from `altar.node`; causeways hold y 5±0.05 from 18 to 41.5 m; the 12 `JSON.stringify(solids)` differ.
- `modsFor` must work with `{fx, life, role, egg}` only (`client/session.js:101`).
- `raycast` and `stepMovement` return shared objects: read them before the next call. The caller must drain `M.events`.
- Defaults disagree: `arena()` and `createMatch()` → caldera; `arenaSpec(unknown)` → jungle ✔probe.
- Determinism: the mover is quantised to 1e-4 every tick, so host and client must run the same JS math.

## 4. Seams for the overhaul
- Animation graph. Inputs: the 21 frame fields plus the one-shot events above (swing resolves into bust/whiff, slamStart into slam). The local player's jump/land/dash/mantle come from predicted `stepMovement` events (`client/game.js:456`). Gaps: `act` is a level with fixed durations (match.js:260, 321, 338, 363); no interaction-start event; no mantle duration or target for remote players; no surface id in `land`/`impact`; no hit direction. A new frame field means changing `FRAME_LEN` (:822), `decodeFrame` (`client/session.js:52`) and `ROOM_VERSION`.
- IK and weapons. The authoritative muzzle is abstract: 0.35 m right and 1.35 m up of the capsule (:284). `aimFrom` uses `CONFIG.camera.distance/shoulder/height` as the crosshair model, so a new camera rig must keep those numbers in sync; bots aim through the same function.
- Ragdolls and props. The sim has no rigid bodies. Cosmetic ragdolls are safe on bust, elim and lava: the sim stops moving RESPAWNING and ELIMINATED players (:240–245). Knock reactions (gusted, geyser, slam; flags knocked, stagger) and DOWNED keep an authoritative capsule. Static physics colliders can be generated one-to-one from `layout.solids` (skip `only`).
- World art. Keep `layout.solids` as collision truth; art must respect footprint and top height. New shapes need spec fields plus `buildArena` branches with matching nav. `world()` resolves by id through `ARENAS` (:13, :111), so ad-hoc layouts cannot be injected.
- Dedicated backend. `createRoom(code, send, drop, now, {localOnly})` with `src/shared/*` already runs under Node; the client has a dormant WebSocket path (`engine/transport.js:12`, `:107`, `/rooms/<code>`). Measured ✔probe: ~60 µs per tick with 8 bots; ~1 kB of JSON state per client per snapshot. The layout is not `structuredClone`-able (`nav.add` is a function); rebuild it from the id on each side.
- Deletable: `M.overtime`, `M.lavaFrom`, `M.roundStats`, `isEnemy`, `defenders`, egg `prog`, projectile `sx`/`sz`, layout `bounds`, `highLedge`, `walkway`, `steps`, `bridgeA`, `bridgeB`, solid `hard`/`vault`, `plan.urgent`, `out.walk`, `FX.STAGGER`.

Pinned by tests (change: failing test):
- `applyFx` stacking, immunity timers: `test/match.test.js` 'status effects never stack and immunity follows Stuck'.
- Role swap, egg hand-off, zone count: `test/match.test.js` 'roles: team A steals first; protectors become Hunters at the Eruption'; `test/arenas.test.js` '1v1 through 4v4 retain the chosen arena, fill open slots, scale eggs and swap carriers'.
- Bots finishing a match, room message shapes: `test/match.test.js` 'a full bot match runs: 2 rounds, side swap, scoring, final result'.
- Layout invariants (§3): `test/arenas.test.js` 'all arenas have connected routes, supported spawns and continuous causeways'.
- `arenaSpec` validation: `test/arenas.test.js` 'only the host changes the arena or capacity, and shrinking cannot evict humans'.
- Egg bounce, caldera rail geometry: `test/arenas.test.js` 'a glancing toss rebounds across the rail normal and retains forward speed'.
- `modsFor` inputs, frame indices 10/11/17, mover-first private block: `test/netcode.test.js` 'prediction stays within a few cm at 150 ms RTT in caldera' (and `in jungle`).
- Caldera nest and bridge geometry: `test/movement.test.js` 'mantle: jumping into the 1.5 m altar edge climbs onto it', 'rails block walking off the main bridge; stuck stops movement'.

## 5. Hazards
- No quality-preset branches in these four files.
- Bug, match.js:636 with :133: `stealTimes.push(M.t)`, but `M.t` resets on OVERTIME, so an overtime steal logs ~0 s ✔probe and skews the sudden-death tiebreak.
- Bug, match.js:177: `sort(() => r() - 0.5)` is a biased, engine-dependent shuffle. Over 20,000 seeds the extraction isle landed NE 16%, SE 38%, SW 28%, NW 19% ✔probe.
- bots.js:146 uses `Math.random()`: identical seeds diverge, and seeding it restores determinism ✔probe. The room seed is also `Math.random` (`createRoom.js:71`).
- Client event bugs: `client/game.js:406` positions pickup audio/FX at `frames[eggId]` instead of the picker; `client/game.js:433` tests an undefined third field, so the killfeed always says "The caldera downed…".
- match.js:555: `safe` is not throttled (60 Hz while lava dps hits a zoned Stealer); `dmg` is.
- `M.t` is an accumulated float, so thresholds fire a tick late (40.02).
- Per-tick allocations: `.filter` on `M.proj`, `M.clouds`, `M.puddles` (:372–376); `stealers(M)` in `stepEscapeClock` and bots; closures in `interact`; `emptyCmd`, plan, `aimAt` and `chest` objects per bot; A* Sets and Maps; `packPrivate` spreads at 30 Hz.
- Hot loops: `nearestNode` scans every node with up to one raycast each, twice per replan; `visible` raycasts per bot per enemy per tick; `sweepPlayers` takes 5 samples × players × 2 substeps per projectile.
- Nav radii are literals (9.6, 13.4, 17.2…), not derived from `CONFIG.arena`. Bots also assume the Nest at the origin (bots.js:281, 297, 349). The walkway, step stones and high ledge have no nav nodes.
- Also: 4 egg spots and `spawns[k%4]` cap teams at 4; match.js and bots.js import each other (call-time only); bot planners use an unclamped difficulty (bots.js:256, 276, 315, 354).
