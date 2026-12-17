# Credits and licenses

The original Blender meshes, procedural materials, animation and sound are this project's own work. The game loads the bundled `caldera.glb` from the same origin. The editable Blender file is excluded from the web build.

## Blender collection

[tools/forge.py](../tools/forge.py) builds [caldera.blend](caldera.blend) and [caldera.glb](caldera.glb) in Blender 4.3. The 23 meshes include character equipment, four weapons, the Sunbird egg, the extraction skyship, a vault chest, altar decorations, bridge beacons and watchtowers. [Rendering notes](../docs/rendering.md) describe the export.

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
| PeerJS (multiplayer transport) | 1.5.5 | MIT |
| React / React DOM | 18.3.1 | MIT |
| Vite + @vitejs/plugin-react (build only) | 5.4 / 4.7 | MIT |
| Playwright (browser tests only) | 1.62.1 | Apache-2.0 |

## Generated in-game (this project's own work)
| What | Where |
|---|---|
| Customisable faces, skeletal binding of Blender equipment, action and cloth animation | `src/client/characterModel.js` |
| Ropes, bridges, islands, ruins, volcano, caldera rim and placement of Blender props | `src/client/players.js`, `fx.js`, `world.js`, `lavaSky.js` |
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
