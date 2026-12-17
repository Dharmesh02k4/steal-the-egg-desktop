# Credits and licenses

Every asset the game ships or loads is listed here. There are **no downloaded models,
textures, HDRIs, animations or audio files** in this build: they are generated at runtime
by the game's own code (see "Generated in-game" below), so they carry this project's own
license. External pieces are fonts and code libraries only.

## Fonts (bundled)
| Asset | Source | License |
|---|---|---|
| Cinzel 600/800 (titles) | The Cinzel Project Authors, via `@fontsource/cinzel` 5.3.1 (npm) | SIL Open Font License 1.1 |
| Barlow 400/600 (UI) | The Barlow Project Authors, via `@fontsource/barlow` 5.3.1 (npm) | SIL Open Font License 1.1 |
| Barlow Condensed 500/700 (HUD) | The Barlow Project Authors, via `@fontsource/barlow-condensed` 5.3.1 (npm) | SIL Open Font License 1.1 |

The OFL allows bundling the fonts with the game; the full license text ships inside each
package (`node_modules/@fontsource/*/LICENSE`).

## Code libraries (bundled)
| Library | Version | License |
|---|---|---|
| three.js | 0.180.0 | MIT |
| postprocessing (pmndrs) | 6.39.6 | Zlib |
| n8ao (ambient occlusion) | 2.1.1 | ISC |
| PeerJS (unchanged v1 multiplayer transport) | 1.5.5 | MIT |
| React / React DOM | 18.3.1 | MIT |
| Vite + @vitejs/plugin-react (build only) | 5.4 / 4.7 | MIT |

## Generated in-game (this project's own work)
| What | Where |
|---|---|
| Characters: the v1 procedural 3D humanoids (same build and customisation), baked to skinned meshes, plus role gear (masks, harness, armour, capes) | `src/client/characterModel.js` |
| Guns, eggs, skyship, crates, ropes, bridges, islands, ruins, volcano, caldera rim | `src/client/players.js`, `fx.js`, `world.js`, `lavaSky.js` |
| PBR rock, carved stone and wood textures (albedo, normal, roughness, AO), baked on the GPU at load | `src/client/materials.js` |
| Lava, sky and environment lighting (procedural "HDRI" rendered to a PMREM cube) | `src/client/lavaSky.js` |
| Particles, smoke, embers, zone domes, tractor beam | `src/client/fx.js` |
| Colour-grading LUT, status overlays, heat haze | `src/client/renderer.js` |
| All sound effects, ambience and music (WebAudio synthesis) | `src/client/audio.js` |

## System services (not shipped)
| What | Notes |
|---|---|
| Announcer voice | Browser Web Speech API using voices already installed on the player's device. No voice files are bundled. Can be turned off in Settings. |
| PeerJS signalling | The public PeerJS cloud broker used by v1 (unchanged). |
