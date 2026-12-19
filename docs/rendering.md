# Rendering Caldera Heist

## Eight players in Emerald Jungle

The production benchmark puts all eight characters in view on Low at 844 × 390. With adaptive scaling and transparent effects disabled, it measures eleven renders after four warm-up frames. A one-pixel readback at the end of each frame forces the CPU to wait for rendering.

| Metric | Caldera Nest at `63c894d` | Emerald Jungle |
|---|---:|---:|
| Triangles | 126,326 | 121,995 |
| Draw calls | 35 | 41 |
| Median render and pixel readback | 319 ms | 322 ms |

Both runs used Chromium with SwiftShader on the same CPU-only machine. Jungle submitted 3.4% fewer triangles and stayed below the 150,000 limit. Drawing the extra scenery took six more calls. The 3 ms difference in median time is small enough to be run-to-run variation. Measure on real mobile and desktop GPUs before setting a frame-rate target.

Low skips off-camera terrain, uses painted lighting for distant silhouettes and small plants, and applies a filmic curve in the existing effects pass. Medium and higher retain AgX. Each arena has its own fog, surface tint, sun and sky. The scenery uses painted meshes, wind deformation and instancing. Near the camera, the animation controller samples ground height for foot placement and blends strafe, acceleration and landing into the stride.

## Earlier Caldera measurements

This comparison uses the production build, a fixed camera facing the Nest, eight characters, and the Low preset at 844 × 390 drawing-buffer pixels. Both builds ran in headless Chromium with SwiftShader on the same CPU-only Cloud computer.

| Metric | Previous build `6bcb4a5` | Blender update |
|---|---:|---:|
| Triangles | 263,143 | 124,849 |
| Draw calls | 31 | 35 |
| Median render and pixel readback | 605 ms | 199 ms |

The new scene uses four extra draw calls for the additional assets and submits about 53% fewer triangles. The benchmark hides transparent effects, disables adaptive scaling and positions all eight characters in view. It discards four warm-up frames, then times eleven frames with a one-pixel readback after each render. Readback forces synchronization. These are software render timings for a controlled scene. They cannot predict real phone or laptop FPS, network latency, or sustained thermal performance.

The realistic environment pass was measured the same way on a faster Cloud computer, alternating the two builds. The scene went from 124,849 to 128,113 triangles (more sides and rows on cliff columns, the rebuilt chest and watchtower) with 35 draw calls before and after. The median moved from about 69 ms to about 72 ms. Low gained no texture samples or passes.

### Reproduce

Use Node 24 and a Chromium installation. Run `npm ci`, `npm test`, `npm run build`, then `npm run test:render`. Install the browser with `npx playwright install chromium` if needed, or select a system browser with `CHROMIUM_PATH=/usr/bin/chromium npm run test:render`. The script starts and closes a loopback preview automatically. It checks the landscape menu, a short jump tap, pause and resume, the fixed scene's 150,000-triangle budget, the eruption, extraction and return to menu. A separate 1920 × 870 desktop run uses the default settings for an eight-thread laptop. It checks the drawing-buffer limit and verifies that an egg delivery and glue effect introduce no new shader programs.

To compare a separately served older build, run `npm run test:render -- http://127.0.0.1:5175/` using its local URL. This runs only the common benchmark so older builds can be measured without the new controls. The in-game FPS display is useful for real-device testing. Check a busy Nest fight, smoke, the eruption and the extraction beam after several minutes of play.

## Rendering decisions

- High and Ultra render the scene into a 4x multisampled buffer, so geometry edges are resolved before ambient occlusion, bloom and grading; SMAA remains the fallback where multisampling is unavailable. A final sharpening pass (Medium and up) restores detail lost to resolution scaling and clamps each pixel to the range of its neighbours, so it cannot ring.
- High and Ultra replace the generated rock, stone block and timber textures with photo-scanned Poly Haven sets at 1024 pixels, packed into the same two-texture layout so the triplanar shader, ash, moss and arena tints are unchanged. The choice is made once at startup from the saved preset.
- High and Ultra add shafts of sunlight (three-good-godrays) marched against the sun's shadow map: 40 steps on High, 64 on Ultra. The shafts take the arena's sun colour. None of this was measured on a GPU; in software rendering High at 1280 x 720 dropped from about 2.0 to 1.4 frames per second.

- Low uses diffuse terrain lighting, two dominant-axis texture samples and a baked contact map. A constant sky and lava ambient term stands in for the environment map there. Medium and higher blend material detail across all three axes and add one low-frequency sample that breaks up tiling. The flow texture for clouds and lava is generated once. Opaque geometry fills depth before the lava and sky draw.
- The baked surfaces are dark basalt (ridged relief, cooling joints, vesicles), weathered ashlar with thin sooty joints, and silvered timber. Cliff sides stretch the texture vertically, darken with bedding and scorch near the lava. Ash settles in the hollows of the height map. Lava light reaches only faces that look down at the lake and falls off within a few metres.
- The lava lake is a dark crust broken by thin incandescent seams along plate boundaries, with a blackbody colour ramp and wider seams over upwelling zones. Distance haze fades the crust and leaves the seams visible. Only the seams exceed the bloom threshold.
- The Caldera sky is a hazy dusk with a low sun and one ash cloud layer. The eruption column is placed at the volcano's real position and reuses the cloud samples. Fog takes the sky's horizon colour so the rim and far islands fade into it.
- Light balance is a warm low sun, a cool grey sky fill and a weak lava bounce. The grade is close to neutral under AgX, with mild contrast, slightly reduced saturation, a high bloom threshold and a light vignette. Team colours, zone rings, eggs and beams keep their own emissive colours.
- Each character is one skinned mesh and one draw call. The runtime joins the chosen pieces from `people.glb` (head, hands, outfit, hair, glasses) and resolves skin, hair, accent and team tints into vertex colours, so every look shares one material and one 2048² atlas (1024² on phones). The detail texture packs a tangent normal in RG and a mask in B: on the face it blends in brows, hairline and optional beard in the hair colour, and inside the hair tile it is the cut-out that frays strand tips. Your own character and the menu line-up use the full meshes (14,000 to 16,500 triangles); every other player uses the second level of detail (about 5,500 to 6,000). The fixed local bounding sphere accommodates action poses. The animation layers turn banking, ascent, falling, landing, dash and mantle onto the stride, with leg lengths taken from the skeleton. The cape responds to speed, turning and vertical velocity.
- Repeated props use instanced meshes. A camera-frustum test compacts visible transforms. Offscreen shadow casters stay in the light pass. Egg lights keep stable shader variants as players secure eggs.
- Adaptive resolution measures half-second windows. A window averaging at least 60 ms per frame goes straight to the minimum scale to avoid a second resize. Between 36 and 60 ms the scale drops by 20 percentage points. Two windows slower than 22 ms per frame drop it by 10 points. Recovery requires twelve fast windows. The scale range is 60–100% per axis, with a separate pixel cap per preset. The controller counts very slow frames but limits the influence of a single stall. The HUD stays at native resolution.
- Smoke uses a fixed set of 16 overlapping puffs per persistent cloud. The impact burst runs separately. Combat shaders are prepared at startup and on quality changes. This shifts some work to loading.
- Remote playback advances once per rendered frame. It smooths out uneven snapshot arrival and starts a fresh buffer each round. The match worker and prediction still run at their original fixed tick rate.
- The browser loads three GLBs for props, characters and scenery. The Vite production build still warns about the main JavaScript chunk, which includes Three.js and postprocessing.

## Blender workflow

### Scenery

[grove.blend](../assets/grove.blend) contains the palms, firs, broadleaf trees, cacti, crystals and ground cover. [grove.py](../tools/grove.py) regenerates both the editable file and the optimized [grove.glb](../assets/grove.glb) with Blender 4.3.2. Save any manual edits separately before running this command from the repository root.

```sh
blender -b -t 4 --python-exit-code 1 --python tools/grove.py
```

The main scenery has full and simplified meshes. The five large forms also have distant silhouettes. [biomes.js](../src/client/biomes.js) controls their distribution and colour. Change playable trunk locations in [arena.js](../src/shared/arena.js) so collision and visual placement stay in sync.

### Equipment and architecture

Open [caldera.blend](../assets/caldera.blend) to inspect the vertex-painted library. Each object has a local origin at its attachment point. The display grid scales and positions objects for inspection. The script exports the game meshes at their original scale before arranging this grid.

The canonical source is [forge.py](../tools/forge.py). From the repository root, regenerate the GLB using Blender 4.3 or newer with the bundled glTF exporter. The current files were built with the `bpy` 5.3 Python module by running `python tools/forge.py --blend`.

```sh
blender -b --factory-startup --python-exit-code 1 --python tools/forge.py
```

Append `-- --blend` to regenerate the editable library too. Regeneration overwrites the generated files, so preserve manual edits first. The exported game axes are Y up and Z forward. Each mesh has a single indexed primitive, linear vertex paint and a custom `_SURFACE` vector containing roughness, metalness and emission. Negative roughness selects the team dye on character parts. The runtime uses the absolute value for shading.

## Web references

- [MDN WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) covers back-buffer sizing, batching and fragment work.
- [Three.js InstancedMesh](https://threejs.org/docs/pages/InstancedMesh.html) covers sharing geometry and changing instance transforms.
- [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) documents the render statistics and drawing-buffer dimensions.
- [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) describes parsing the Blender export.
