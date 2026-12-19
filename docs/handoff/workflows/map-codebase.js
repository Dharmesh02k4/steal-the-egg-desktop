export const meta = {
  name: 'map-codebase',
  description: 'Six read-only specialists map the Steal the Egg codebase into structured subsystem maps',
  phases: [{ title: 'Map', detail: 'one reader per subsystem writes a structured map file' }],
}

const SCR = '/tmp/claude-0/s/479615911962/scratchpad'
const CONTEXT = `Project: "Steal the Egg" — a browser 3D team game (Vite + React + three.js 0.180 + pmndrs postprocessing + n8ao; shared authoritative simulation in src/shared; peer-to-peer rooms). Repo: /home/user/steal-the-egg (dependencies installed; "npm test" = node --test; passes 32 tests).
The overall effort (other agents, later) is a "next-gen" overhaul: AAA-quality rendering, real animation clips with a blend graph + IK replacing the procedural pose() function, real physics (ragdolls/props), a Windows/Steam desktop build, and a separated dedicated backend, while keeping the game concept and rules. Today is 2026-12-18.
YOUR ROLE: read-only code cartographer. Do NOT modify any file inside the repo. Read the listed files COMPLETELY (not excerpts), then write a precise map that lets an engineer who has never opened these files extend or replace them safely.`

const FORMAT = `Write the map as markdown to the given output path with the Write tool. Structure:
1. "Purpose & data flow" (who calls whom, per-frame/per-tick order).
2. Per file: every export with its signature, arguments and return shape; important internal functions; module-level state; constants. Quote exact field names of the objects passed between modules.
3. "Contracts & invariants" (things tests or other modules rely on; units; coordinate conventions; determinism requirements).
4. "Seams for the overhaul": concrete places to hook the new systems, what can be deleted/replaced, and what would break if changed (name the test file + test name that pins it).
5. "Hazards": perf-sensitive loops, allocation hot spots, quality-preset branches, hacks, dead code, bugs you noticed (with file:line).
Be exact and dense: 1500-3000 words. No filler. Then return (as your final message) a summary of at most 250 words with the most important facts for an architect.`

const READERS = [
  { key: 'sim-core', files: 'src/shared/game.config.ts, src/shared/movement.js, src/shared/collision.js, src/shared/math.js, src/shared/protocol.js, test/movement.test.js',
    focus: 'The kinematic capsule controller and its tunables; the exact per-player state fields (and which of them are encoded into network frames in protocol.js, with quantization); input command format; how grounded/slope/step/mantle/dash/knockback/stamina work; which numbers the tests pin. Also say what a "frame"/view object contains for the renderer (every field name and meaning, e.g. facing vs yaw, act codes, life codes, role codes).' },
  { key: 'match-bots-arena', files: 'src/shared/match.js, src/shared/bots.js, src/shared/arena.js, src/shared/arenas.js, test/match.test.js, test/arenas.test.js',
    focus: 'Match phases and events (list every event kind emitted to clients with payload fields — these drive VFX/audio/animation), weapons and status effects, egg lifecycle, zones/extraction/lava, scoring; bot nav graph; how arena layouts are generated (solids/ramps/platform shapes, the data structure used by collision AND by rendering AND by the minimap), and the 12 arena definitions (which parameters vary).' },
  { key: 'net-engine', files: 'src/engine/createRoom.js, src/engine/roomWorker.js, src/engine/transport.js, src/client/session.js, src/client/playback.js, test/netcode.test.js, tools/check-rooms.mjs, vercel.json',
    focus: 'Room lifecycle and message protocol (every message kind with fields), authority runner (worker vs main thread), transports (PeerJS / BroadcastChannel / local / any WebSocket server mode remnants), client prediction + reconciliation + interpolation buffers, lag simulation, timeouts. Spell out exactly what would be needed to host the same room logic in a standalone Node.js dedicated server process speaking WebSocket (which functions are environment-agnostic, which touch Worker/window/Peer APIs).' },
  { key: 'render-world', files: 'src/client/renderer.js, src/client/renderBudget.js, src/client/materials.js, src/client/lavaSky.js, src/client/clouds.js, src/client/world.js, src/client/biomes.js, src/client/collection.js, test/graphics.test.js, docs/rendering.md, tools/check-render.mjs',
    focus: 'The render pipeline: renderer creation, post chain per quality preset, resolution scaling; how lighting is set up (sun, ambient, env map/PMREM, shadows incl. shadow camera fitting); every custom shader (ShaderMaterial or onBeforeCompile) with its uniforms and purpose; how terrain/platform meshes are built from the arena layout; how props/scenery GLBs are loaded, instanced, culled and LODed; how each of the 12 biomes customises sky/fog/tints/vegetation; texture generation (sizes, formats). List all scene-graph top-level objects and their update functions. Note what graphics.test.js and check-render.mjs assert (triangle budgets, shader-program counts, etc.).' },
  { key: 'game-chars-fx', files: 'src/client/game.js, src/client/players.js, src/client/characterModel.js, src/client/fx.js, src/client/camera.js, src/client/input.js, src/client/audio.js, src/client/hud.js',
    focus: 'The client game controller main loop (order of updates each frame), how views/frames reach players.js, the character rig (bones, skeleton source, assemble() attribute layout, material shader hooks), every input to the procedural pose() function and every gameplay state it visualises (so a clip-based animation graph can cover all of them), gun attachment, egg anchor, x-ray outline, name tags; the camera rig (follow, collision, FOV, shake); input sampling (keyboard/mouse/touch; any gamepad?); FX systems (particle pools, decals, beams, zone domes) and their APIs; audio (WebAudio synthesis graph, footstep hook); HUD glue. List window.__egg debug surface.' },
  { key: 'ui-tools-assets', files: 'src/App.jsx, src/main.jsx, src/ui/Hud.jsx, src/ui/Screens.jsx, src/ui/store.js, src/styles/game.css (skim structure only), package.json, vite.config.js, index.html, tools/forge.py, tools/grove.py, tools/people/body.py, tools/people/export.py, tools/people/part.py, tools/people/outfit.py, tools/people/gear.py, tools/people/hair.py, tools/people/atlas.py, tools/people/soft.py, tools/people/build.py, tools/people/mh.py, tools/people/preview.js, assets/CREDITS.md',
    focus: 'UI screens/state store/settings (every setting key and where it is persisted and applied), customization options ("look" object fields). Then the asset pipelines in depth: tools/people (how the MakeHuman CC0 base mesh from the "anny" wheel is morphed, how the game_engine rig + weights are collapsed into the game BONES/PARENT skeleton in body.py — list the exact bone lists and the mapping from MakeHuman bones to game bones, the bind pose convention, how clothes/hair/gear are generated, the GLB layout written by export.py: attributes incl. _SURFACE / COLOR_0, extras JSON, LOD naming, atlas tile layout of people-albedo.webp/people-detail.webp), tools/forge.py and tools/grove.py (object names exported, conventions). Also inspect the three shipped GLBs with a small node script that parses the GLB JSON chunk (do not write scripts into the repo; put them in ' + '/tmp/claude-0/s/479615911962/scratchpad/maps/' + ') and list mesh names, vertex/triangle counts and custom attributes. State precisely what must change in tools/people to export a full UE-style humanoid skeleton (pelvis, spine_01..03, neck_01, head, clavicle/upperarm/lowerarm/hand, thigh/calf/foot/ball, optionally fingers) with proper skin weights instead of the collapsed 18-bone rig.' },
]

phase('Map')
const results = await parallel(READERS.map(r => () =>
  agent(`${CONTEXT}

FILES TO READ COMPLETELY (paths relative to /home/user/steal-the-egg): ${r.files}

SPECIAL FOCUS: ${r.focus}

OUTPUT PATH: ${SCR}/maps/${r.key}.md

${FORMAT}`, { label: `map:${r.key}`, phase: 'Map' })
    .then(summary => ({ key: r.key, path: `${SCR}/maps/${r.key}.md`, summary }))
))
return results.filter(Boolean)
