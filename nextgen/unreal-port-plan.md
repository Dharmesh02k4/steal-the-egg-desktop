# Unreal Engine 5 port plan

## Engine setup

- Unreal Engine 5.7 or newer, C++ project from the Third Person template, Lumen global illumination and reflections, Nanite geometry, Virtual Shadow Maps, Temporal Super Resolution.
- Assets: Fab (Quixel Megascans surfaces, rocks, plants), Poly Haven (CC0), MetaHuman for characters, Water plugin for the harbour, Niagara for effects.
- Animation: the Game Animation Sample project (motion matching with a large locomotion set) retargeted to MetaHuman.

## What carries over from this repository

| Here | In Unreal |
|---|---|
| `src/shared/game.config.ts` | Every gameplay number. Port as a data asset or config struct; do not retune. |
| `src/shared/match.js` | The rules: phases, eggs, zones, extraction, scoring. Re-implement in a GameMode and GameState; the tests in `test/match.test.js` describe the expected behaviour. |
| `src/shared/movement.js` | Target feel and numbers (speeds, jump height, dash, mantle). Rebuild on CharacterMovementComponent or Mover. |
| `src/shared/arena.js`, `arenas.js` | Arena layouts: positions and sizes of the nest, vaults, bridges, isles. Export them as JSON and build blockouts from them. |
| `src/shared/bots.js` | Bot behaviour as a reference for Behavior Trees or State Trees. |
| `docs/handoff/maps/*.md` | Written maps of the simulation, match and netcode. |
| `tools/anim`, `assets/motion.bin` | Not needed; Unreal has its own animation pipeline. |

Networking does not carry over: use Unreal replication with a dedicated server build, and Steam or Epic Online Services for sessions.

## Milestones

1. **Grey box**: one arena (Sunlit Harbor) blocked out from the exported layout, third-person character with the config's movement numbers, eggs, vaults, one full Heist round against bots.
2. **Vertical slice**: the harbour arena at final quality: Water plugin bay, Megascans quay and rocks, foliage, ships, MetaHuman stealers and protectors, motion-matched locomotion, time-of-day lighting. This is the milestone to judge the look on.
3. **Full match**: Eruption, Escape, extraction, hunters, scoring, UI.
4. **Online**: dedicated server, sessions, Steam and Epic builds.
5. **More arenas**, performance passes, Steam Deck.

## Risks

- Scope: this is a new game on a new engine. The JS game stays playable while it is built.
- Performance: Lumen and Nanite with MetaHumans need a mid-range GPU or better; plan quality tiers early.
- Licences: Megascans and MetaHuman are free for Unreal projects only; check each Fab asset's licence.
