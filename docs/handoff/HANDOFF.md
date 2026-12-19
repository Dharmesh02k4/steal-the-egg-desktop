# Handoff: next-gen overhaul of Steal the Egg

Working notes for whoever continues this branch. Delete `docs/handoff/` once the overhaul is finished.

## How to continue in a new session

Paste this as the first message:

> Continue the next-gen overhaul of Steal the Egg. Fetch branch `claude/dazzling-ptolemy-86uy6n`, read `docs/handoff/HANDOFF.md` completely, then carry on from "Progress log" and "Remaining work". Work one task at a time and commit + push after each one, updating the progress log.

## The owner's request

Make the game look and move like a current AAA title: realistic graphics, characters that walk, run and jump like real people, believable physics. If the browser is the limit, ship it as a Windows application for Steam with a separated backend. Keep the game concept; fun additions are welcome.

Honest scope note to pass on: a literal match for a multi-thousand-person AAA production is not achievable here. The achievable jump is real animation clips, modern lighting and post, cosmetic physics, a desktop shell and a dedicated server. Everything visual is verified only in software-rendered headless Chromium; real GPU frame rates need testing on hardware.

## Progress log

Update this list after every task.

- [x] Scouting: repo, toolchain, reachable asset sources (details below).
- [x] Verification after each task: `npm test` (35), `npm run build`, `npm run test:render`, `npm run test:rooms`, `npm run test:desktop` all pass in headless software rendering. No independent code review was done and nothing was run on a real GPU.
- [x] Sunlit Harbor arena (`harbor`): `src/client/water.js` (water shader with analytic sky reflection and sun glint, coast with town, moored Poly Haven ships from `tools/harbor.py`), habitat entry with `sea: 'water'` in `biomes.js`, hooks in `world.js`, `fx.js`, `game.js`. `node tools/shots.mjs out.png harbor high "x,y,z,tx,ty,tz"` screenshots any arena. Not done: real planar reflections of ships and islands, shoreline foam from scene depth, balustrades and quay props, water-specific HUD text and splash effects, a bluer sky dome with proper clouds.
- [x] Desktop repository made desktop-first (`npm start` launches the app fullscreen on High, no web deploy config), `docs/publishing.md` for Steam and Epic, and `nextgen/` with the Unreal Engine 5 plan, Blender pipeline, AI workflow notes and five prompts. Nothing in `nextgen/` has been built.
- [x] Desktop repository: `Dharmesh02k4/steal-the-egg-desktop` (remote `desktop` in the original session) holds the same history on `main`. It is the same web technology in an Electron shell; no native-engine port exists.
- [x] Research (partial, cut off by a usage limit): 3 of 6 code maps, character-asset research, clip catalogue, retargeting prototype, renderer probes. The other topics were never run; their questions are in `workflows/`.
- [x] Clip-driven character animation. `tools/anim/build.py` retargets 19 clips straight onto the existing 18-bone skeleton and writes `assets/motion.bin`; `src/client/motion.js` blends them (idle/walk/run/sprint with stride matching, hips turned toward travel for strafe and backpedal, air/fall/landing, crawl, mantle, interact, dizzy, emotes) on top of the old procedural pose, which still supplies arms for aim/carry/tag/status, the cape and foot offsets. `npm test` (33) and `npm run test:render` pass. `node tools/anim-shots.mjs <dir>` renders every state for review.
  - Not done: full 53-bone skeleton export (fingers, toes, clavicles), strafe/backwards run clips, a dash roll, an emote wheel (clips `cheer, clap, dance, dab, greet` are already in the pack; needs an input and a field in the player frame), facial animation.
  - Movement tuning in `src/shared/movement.js` was left alone: its numbers are pinned by `test/movement.test.js`.
- [x] Dedicated server (`server/index.js`, `test/server.test.js`, `Dockerfile`) and Electron shell (`desktop/`, `npm run dist:win` builds `release/win-unpacked` on Linux). See `docs/desktop-and-server.md`.
  - Gamepad: `src/client/input.js` (`I.gamepad(dt)`, `I.rumble`), standard mapping, verified with a simulated pad in Chromium. Menus are not navigable by controller.
  - Not done: steamworks.js integration beyond the guarded hook in `desktop/main.js`, app icon, code signing, matchmaking/quick-play queue on the server, in-game UI for choosing a server.
- [ ] Rendering and world art pass. Done so far in `src/client/renderer.js` + `CONFIG.graphics`: 4x MSAA and sun shafts on High/Ultra, sharpening on Medium and up. Not done: three 0.187 upgrade, cascaded shadows, atmosphere/volumetric clouds (working prototype in `spike/render-probe/main.js`), denser vegetation, PBR textures for terrain, skin/eye/hair shading for characters (sources in `research/assets-characters.md`).
- [x] Ragdolls: `src/client/ragdoll.js` (Verlet joints and sticks, no dependency), started in `src/client/players.js` when a player becomes RESPAWNING or ELIMINATED. Flat floor only. Not done: collision with the arena, physical props and debris, cloth; Rapier was not added.
- [ ] Verification pass, docs, credits.
- [x] The owner allowed `dl.polyhaven.org, api.polyhaven.com, ambientcg.com, quaternius.com, kenney.nl` on the Default environment. First scan pass done: `tools/terrain.py` packs three Poly Haven sets into `assets/terrain/`, `applyScans()` in `src/client/materials.js` swaps them in on High/Ultra.
  - Next with these sites: HDRI skies for image-based lighting, scanned rock and plant models from Poly Haven to replace the low-poly scenery in `grove.glb`, PBR fabric/leather for clothing, per-arena texture sets (snow, sand, ice) instead of one set tinted twelve ways.

## Verified environment facts (2026-12-18)

- Node 22.23, npm 10.9, Python 3.13, ffmpeg, docker, xvfb. No GPU: Chromium renders with SwiftShader (about 2 fps at 1280x720 on the High preset).
- `npm ci`, `npm test` (32 tests) and `npm run build` pass on the starting commit `a5cbd64`.
- Playwright: the repo pins a version whose browser is not installed. Launch with `executablePath: '/opt/pw-browsers/chromium'` and args `--enable-unsafe-swiftshader --use-angle=swiftshader --disable-dev-shm-usage`; for the repo tools set `CHROMIUM_PATH=/opt/pw-browsers/chromium`. Do not run `playwright install`.
- The game exposes `window.__egg` (`store`, `actions.quickPlay()`, `S()`, `R`, `input`); with `?debug=1` a solo room accepts `S().send({k:'dbg', op:'phase', ph})`.
- Blender as a module: `python3 -m venv /opt/bpyenv && /opt/bpyenv/bin/pip install bpy==5.3.1 numpy pillow`.
- MakeHuman CC0 data used by `tools/people`: `pip download anny==0.6.2 --no-deps`, unzip `anny/data/mpfb2/*`.
- Electron 45.8.2 (Chromium 156, Node 24) installs from npm and starts under `xvfb-run` with `--no-sandbox`.
- Network: npm, PyPI and anonymous `git clone` of public GitHub repositories work (no Git LFS objects, no release downloads). Poly Haven, ambientCG, Quaternius, Kenney, itch.io, Sketchfab and `files.makehumancommunity.org` are blocked. The session was told to finish everything else first and then call `update_environment` with `add_allowed_hosts: ["dl.polyhaven.org","api.polyhaven.com","ambientcg.com","quaternius.com","kenney.nl"]`, which shows the owner an approval card.
- npm versions: three 0.187.0 (repo is on 0.180.0), postprocessing 6.39.6 (peer three < 0.188), n8ao 2.1.2, @takram/three-atmosphere 0.19.1, @takram/three-clouds 0.7.6, @takram/three-geospatial 0.9.1, three-good-godrays 0.12.2, three.quarks 0.18.0, @three.ez/instanced-mesh 0.3.16, @dgreenheck/ez-tree 1.1.0, three-mesh-bvh 0.10.1, ktx2-encoder 0.6.0. `realism-effects` 1.1.2 fails to import with three 0.187.
- Usage: four workflows with two agents each exhausted a 5-hour usage limit in about 35 minutes. Work sequentially.

## Key findings

### Why the characters move robotically
`src/client/characterModel.js` drives an 18-bone skeleton (`root, base, body, chest, neck, head, uR/lR/palmR, uL/lL/palmL, thighR/kneeR/footR, thighL/kneeL/footL, cloth`) with a hand-written `pose()` function. Bones have identity rest rotation; limbs hang down -Y.

### CC0 animation clips
- `git clone --depth 1 https://github.com/scottpetrovic/mesh2motion-app` → `static/assets/human/animations/*.glb`: 250 clips, 24 fps, one animation per file, 66-joint UE-style skeleton (`root, pelvis, spine_01..03, neck_01, head, clavicle/upperarm/lowerarm/hand + fingers, thigh/calf/foot/ball`). Licence: CC0 (`LICENSE-CC0.MD`). Blender sources: `https://github.com/Mesh2Motion/mesh2motion-assets`.
- After applying the armature's root rotation the data is metres, +Y up, +Z forward, +X = character's left.
- `research/clip-catalog.compact.json` has per-clip duration, loop type, motion type, foot strikes and natural ground speed. Natural speeds: walk 0.76 m/s, walk-relaxed 0.91, walk-backwards 0.92, strafe 0.73, walk-carry 0.62, walk-injured 0.57, crouch-walk 0.59, pistol-walk 1.12, run-female 3.52, jog 4.72, sprint 7.12, crawl 0.96. The game moves at 4.5 m/s (default) and 7.5 m/s (sprint), so `jog` and `sprint` play at almost natural rate.
- Gaps: no strafe or backwards run clips; aim poses are single frames. The catalogue reports `strafe-left` travelling to the character's right; check visually before wiring.

### Retargeting is proven
`spike/retarget/` retargets the clips onto the MakeHuman `game_engine` rig (53 bones) by matching anatomical frames in world space (maths in the header of `retarget.py`). Results in `spike/retarget/results/`: limb directions match exactly, soles stay within millimetres of the ground after the grounding pass, and the skinned MakeHuman mesh walks and sprints convincingly (`mesh_walk_sprint.jpg`, `mesh_jump_pickup.jpg`). Unfinished when the run stopped: README, the binary pack (`pack.py`), root-motion clips. Wrist and forearm twist values are high in some clips. The scripts hard-code the old scratch directory; change the paths before running.

### Characters, skin, hair
`research/assets-characters.md` lists every reachable CC0 source with fetch commands and a recommended kit (photo skin albedos, Vitruvian skin detail maps, eyes, brows, hair options, 52 ARKit face units in the `anny` wheel) plus the gaps.

### Renderer probes
- Headless Chromium here exposes a WebGPU adapter with `--enable-unsafe-webgpu` (SwiftShader). three 0.187 `WebGPURenderer` rendered a 138k-triangle test scene on both its WebGPU and WebGL2 backends. three 0.187 ships TSL nodes for TRAA, TAAU, SSR, GTAO, SSGI, bloom and sharpening.
- `spike/render-probe/main.js` is a working WebGL2 test page on three 0.187 combining takram atmosphere + volumetric clouds, N8AO, god rays, `SunLight`, `LightProbeGridWebGL`, three.quarks particles and instanced grass. It rendered under SwiftShader (`takram-atmosphere-clouds-grass.jpg`).
- No renderer recommendation was written. Working assumption: stay on `WebGLRenderer` for this pass (phones keep working, all custom GLSL keeps working, everything is testable here) and treat WebGPU/TSL as a later desktop-only tier.

## Proposed architecture (not yet reviewed by anyone)

1. Keep the JS codebase, rules and the deterministic shared sim. Tests stay green.
2. Animation: offline retarget of selected clips to the game skeleton → compact binary pack; runtime pose evaluator on typed arrays (speed blend with phase sync, cross-fades, one-shots, masked upper-body overlays), then the existing procedural layers for aim, carry and status effects, then foot adjustment.
3. Physics: Rapier (WASM) on the client only, for ragdolls on bust/down, debris and props. Authoritative movement stays kinematic.
4. Desktop: Electron shell with a GitHub Actions Windows build; Steam integration behind an optional module.
5. Backend: Node + `ws` server hosting `createRoom` rooms; see `maps/net-engine.md` §4A for the exact seams. P2P and solo stay.
6. Rendering: three 0.187, sun shadows with cascades, HDRI/atmosphere lighting, AO, MSAA with alpha-to-coverage, volumetric clouds and god rays on High/Ultra, denser vegetation. Low/Medium unchanged for phones.
7. Fun additions: emote wheel (clips exist), ragdoll busts, gamepad with rumble, photo mode.
8. Assets: CC0 or own work only; update `assets/CREDITS.md`.

## Files in this folder

| Path | What |
|---|---|
| `maps/sim-core.md`, `match-bots-arena.md`, `net-engine.md` | Complete code maps: exports, state shapes, contracts, seams, test pins. Not mapped: rendering/world, game/characters/FX, UI/tools. |
| `research/assets-characters.md` | Character asset sources, licences, fetch log, recommended kit, gaps. |
| `research/clip-catalog.compact.json` | Metrics for all 250 clips. |
| `spike/retarget/` | Retargeting prototype and validation results. |
| `spike/clips/` | Scripts that built the clip catalogue and contact sheets. |
| `spike/render-probe/` | Sky/lighting test page and headless WebGPU probes. |
| `workflows/` | The four orchestration scripts with every research question. Change `SCR` to a new scratch directory before reuse. |
| `baseline-*.jpg` | The game before the overhaul. |

Paths starting with `/tmp/claude-0/s/479615911962/scratchpad` inside these files belonged to the original session and no longer exist.
