# Steal the Egg — PC desktop edition

A 1v1 to 4v4 heist game for Windows and Linux, packaged as a desktop application for Steam and the Epic Games Store. It starts fullscreen on the High preset, plays with mouse and keyboard or a controller, and hosts online rooms peer-to-peer or through the dedicated server in `server/`.

```bash
npm install
npm start              # build and launch the desktop game (EGG_WINDOWED=1 for a window)
npm run dist:win       # release/win-unpacked/Steal the Egg.exe and an installer
npm run dist:linux     # release/linux-unpacked and an AppImage (Steam Deck)
```

[Publishing on Steam and Epic](docs/publishing.md) · [Desktop shell and server setup](docs/desktop-and-server.md) · [Plan for a native Unreal Engine 5 version](nextgen/README.md)

The game is rendered by Chromium's GPU process inside the application (Electron), so it runs on the graphics card like any other PC game, but it is built with web technology. A native-engine version does not exist yet; `nextgen/` holds the plan and prompts for building one.

Pick an arena and team size before Quick Play or Create Room. The host can also change them in the lobby.

![Emerald Jungle in a two-player team match](docs/screenshots/jungle-heist.jpg)

## Arenas

Emerald Jungle is the default. The original Caldera Nest remains available alongside Glacier Crown, Sunken Oasis, Cedar Highlands, Amethyst Rift, Red Rock Canyon, Coral Lagoon, Amber Vale, Obsidian Eclipse, Cloud Forest, Blossom Summit and Sunlit Harbor.

Sunlit Harbor is the one arena on water: a clear day in a bay with rippled, reflective water, green coastal hills with a town along the shore, and sailing ships at anchor. The rules are unchanged; falling into the water eliminates a player the way lava does, and the tide rises in the Escape. The HUD still says lava there.

All 13 share the four vaults, central Nest and rising lava. Bridge widths, paths across the diagonals, gaps and altar ramps vary. For example, Jungle has two diagonal causeways and Oasis has four. The same layout drives the rendered terrain, collision, bot paths and minimap.

## Graphics and performance

Touch devices, computers with eight or fewer logical cores, and those reporting 4 GB of memory or less start on Low. Other computers start on Medium. High and Ultra remain available in Settings. Saved choices take priority. To try Low without changing a saved preset, open the game with `?quality=low` and leave other settings unchanged. **Settings → Adaptive 3D resolution** adjusts only the 3D drawing buffer when frames run slowly. The HUD and touch controls stay at native resolution. **Show FPS** also displays the current scale relative to the preset limit. The pause button on touch devices opens the match menu.

[See the Blender workflow, measurements and test instructions](docs/rendering.md).

## How a match works
- **2 rounds, sides swap.** Team Obsidian steals first, then Team Jade. Bots fill every empty seat. The Nest holds one egg per Stealer, so a 2v2 round has two eggs.
- **Phase 1 · Heist (2:30).** Stealers spawn at a vault they pick, lift eggs from the Nest altar (hold **F**, 1.2 s)
  and carry them into any vault circle. Protectors tag Stealers to bust them (5 s respawn, the egg flies home).
  Lifting an egg sounds the **Nest Alarm** and outlines the carrier for 3 s. Overtime runs while an egg is carried (max 15 s).
- **Eruption (10 s).** Camera-cut cinematic. Protectors transform into **Hunters**; the first safe zone is revealed.
- **Phase 2 · Escape (3:00).** Each Stealer holds a stolen egg (100 HP). Green zones heal 20 HP/s and block damage, then close.
  The skyship lands at 1:30; stand in its beam 3 s to extract. Lava rises at 2:15 and floods the low walkways.
  Downed Stealers bleed out in 15 s unless revived (3 s, 1.5 s in a zone). Hunters execute downed Stealers and secure dropped eggs.
- **Scoring:** 1 point per egg stolen, 2 per egg extracted. Tied after 2 rounds → sudden death (60 s Heist each side).

### Kits
| Stealer | Protector | Hunter |
|---|---|---|
| Glue Gun (Stuck 10 s / 6 s), Smoke Gun (cloud + Blinded), Gust Blaster (knockback, can push into lava), Dash, toss egg | Tag (2.2 m), Dash, Nest Alarm (optional Snare Net in config) | Ember Blaster (18 dmg, 8/mag), Ground Slam, Claw, Execute, Secure, Dash |

## Controls
Desktop: **WASD** move · **mouse** look (click to lock) · **Space** jump (hold for height) · **Shift** sprint · **Ctrl/Alt** dash ·
**LMB** fire/tag · **RMB** aim · **1/2/3** or wheel guns · **F** interact · **G** toss egg · **Q** slam · **E** claw · **Z** ping ·
**C** swap shoulder · **Tab** scores · **Esc** menu. Jump forward into ledges to mantle.

Controller (standard layout): left stick move (push fully to sprint) · right stick look · **A** jump · **B** dash · **X** interact · **Y** toss egg · **RT** fire/tag · **LT** aim · **LB** slam · **RB** or D-pad left/right guns · **R3** claw · **L3** sprint toggle · D-pad up ping · **Back** scores · **Start** pause. Hits, slams and hard landings rumble. Menus still need a mouse or touch.

Mobile: left stick, drag the right side to look, on-screen Fire / Jump / Dash / Use / Toss / Run, gun wheel, Slam and Claw as Hunter.

## Run locally
```bash
npm install
npm run dev
```
Open http://localhost:5173 and press **Quick Play** for a bot match, or **Create Room** and share the code.

### Tests
```bash
npm test
```
Covers the movement numbers from the spec (jump apex, distances, coyote, buffer, dash, mantle, stamina, slopes),
status-effect rules, a full bot match (2 rounds, side swap, scoring), client prediction at 150 ms RTT, room timeouts, the Blender export, animation poses and adaptive resolution.

Run `npm run test:rooms` to join 1v1 and 2v2 matches from separate Chromium tabs over the local BroadcastChannel transport. Run `npm run build` and `npm run test:render` for the Chromium gameplay checks and eight-player benchmark. See [browser setup](docs/rendering.md#reproduce).

### Test and debug flags
| URL flag | Effect |
|---|---|
| `?lag=150` | Adds 150 ms round-trip latency to this tab's traffic (netcode testing). |
| `?quality=low` (`medium`, `high`, `ultra`) | Overrides the saved graphics preset. |
| `?debug=1` | Solo rooms only: accepts `dbg` messages (`window.__egg.S().send({k:'dbg', op:'phase', ph:4})`) to stage phases. |

## Build and deploy
```bash
npm run build
npm run preview
```
Vercel: push the repo and import it (Vite is auto-detected), or `npx vercel --prod`. Multiplayer is peer-to-peer
(PeerJS, same as v1): the host's tab runs the room in a Web Worker, so no game server is needed. Keep the host tab open.

## Desktop app and dedicated server

`npm run desktop` runs the game in an Electron window and `npm run dist:win` builds the Windows folder for Steam. `npm run server` starts a dedicated server that hosts rooms instead of a player's browser tab. [Setup, configuration and the remaining Steam steps](docs/desktop-and-server.md).

## Code map
| Path | What |
|---|---|
| `src/shared/game.config.ts` | **Every gameplay number** (05-tech §6) plus bot and graphics presets. |
| `src/shared/arenas.js`, `arena.js` | Arena definitions and layout generator for collision, navigation and visuals. |
| `src/shared/collision.js`, `movement.js` | Kinematic capsule controller (04): coyote, buffer, variable jump, apex hang, dash, mantle, knockback. |
| `src/shared/match.js` | Authoritative match: phases, eggs, weapons, status effects, zones, extraction, hazards, scoring. |
| `src/shared/bots.js` | Nav-graph bots with jump links; same input commands as players. |
| `src/engine/transport.js` | PeerJS / BroadcastChannel transport, local Quick Play authority and `?lag` simulation. |
| `server/index.js`, `desktop/` | Dedicated WebSocket server and the Electron shell. |
| `src/engine/createRoom.js`, `roomWorker.js` | v1 room lifecycle (join, tokens, lobby, pause, rate limits) running the v2 match. |
| `src/client/motion.js`, `tools/anim/` | Animation clips: the retargeting tool and the runtime that blends them. |
| `src/client/*` | Renderer + post FX, procedural materials, world, lava/sky, characters, FX, camera, input, audio, HUD, session (prediction / interpolation), game controller. |
| `src/ui/*` | React screens and HUD markup. |
| `docs/v2-plan.md` | Multiplayer map and the list of files touched. |
| `assets/CREDITS.md` | Asset sources and licenses. |

## Screenshots

[Jungle menu](docs/screenshots/jungle-menu.jpg) · [Caldera Heist](docs/screenshots/caldera-heist.jpg) · [Mobile Heist](docs/screenshots/caldera-mobile.jpg) · [Eruption](docs/screenshots/caldera-eruption.jpg) · [Portrait menu](docs/screenshots/caldera-portrait.jpg)

The numbered images below are from the previous art pass.
`docs/screenshots/`: main menu, lobby, Phase 1 at the Nest, Gust/Smoke/Glue, the Eruption (wide + Hunters),
Phase 2 on a rope bridge, extraction, round results, match results with MVPs, and the mobile HUD (portrait + landscape).
They were captured in a headless software renderer, so they show the High preset without a GPU.

## Known issues and limits
- **Hardware coverage.** Geometry budgets and browser flows are checked in software-rendered Chromium. Real device frame times, battery use and thermal throttling still need hardware testing.
- **Character rendering.** Characters are realistically proportioned skinned humans with painted skin, eyes, hair and cloth. Bodies play blended animation clips (walk, run, sprint, jump, landing, crawl, climb, emotes); the stride rate follows ground speed, and the hips turn toward the direction of travel when strafing or backing up. There are no strafe or backwards run clips, fingers and toes do not move, and faces do not animate. Aiming, carrying and status poses for the arms are still procedural. Nearby characters sample the ground to adjust their feet on stairs and slopes.
- **Assets.** The game downloads about 4 MiB of art before the first match, including 0.6 MiB for the scenery library and 0.15 MiB of animation. Computers that are not phones or low-memory devices also fetch 3.5 MiB of scanned rock, stone and timber textures, which only High and Ultra use. Phones and low-memory devices get the textures at half size. A failed asset request displays a loading error.
- **Physics.** A busted or eliminated player falls as a ragdoll for up to 2.8 seconds. It is a client-side effect on a flat floor at the height where the player stood: it does not collide with walls, railings or other players, and each client simulates its own.
- **Network testing.** The suite simulates 150 ms round-trip latency and online timeouts. Cross-device WebRTC remains unverified in this build.
- **Bots:** Easy and Normal bots use bridges only. Hard bots also use the stepping stones and sometimes fall in.
- **Host tab:** online rooms time out inactive connections after 6.4 s. Local Quick Play survives a stalled renderer, although the simulation can keep ticking.
- Not built: Decoy Gun (alternative), rope-bridge snap ("Could"). Snare Net is implemented but off
  (`CONFIG.protector.snareNet.enabled`).
- 01-core-gameplay, 07-roadmap and the spec README were not provided. Rules they would define (scoring, zone
  schedule, sudden death) are derived and marked in `game.config.ts`.
