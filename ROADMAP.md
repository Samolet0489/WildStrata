# WildStrata roadmap

## Iteration 1 · Playable voxel sandbox

Complete. The starting workspace was empty, so there were no earlier acceptance criteria or existing systems to audit.

| Acceptance criterion | Result |
| --- | --- |
| The same seed reproduces a bounded 48 × 26 × 48 voxel world with a valid player spawn. | Pass in unit tests. Seed 6138 and the starting ridge were visible in the production preview. |
| The player can look, walk, sprint, jump, and collide with solid terrain. | Pass in unit tests. Looking and walking were exercised in the production preview. |
| The player can select five materials and place or remove a block within reach. Edits protect the foundation and the player’s body. | Pass in unit tests. Copper selection, visible placement, and removal were exercised in the production preview. |
| Players can pause and resume without losing the current session. Hosts that decline pointer capture support drag and keyboard controls. | Pass in the production preview for drag mode. Position, view, material, and world edits survived pause, and a reload regenerated the world. Native pointer lock remains a manual desktop-browser check. |
| Automated tests, strict type checking, and the static production build pass. | Seven tests passed. Type checking and packaging passed, and the production assets were served successfully over local HTTP. |

The original renderer rebuilt one exposed-face mesh per edit. Before Iteration 2 changes, the seven original tests, strict type checking, and production build passed again. The browser results in this table are the recorded Iteration 1 checks.

## Iteration 2 · Creative building

Complete. Five-block targeting, instant edits, textured blocks, a nine-slot hotbar, and a practice yard are available in the finite world. The existing terrain generator, spawn, and material IDs remain in use. The practice yard intentionally adds deterministic blocks near the spawn.

| Acceptance criterion | Result |
| --- | --- |
| The game launches without errors. | Passed. The production preview entered gameplay with seed 6138. |
| Movement, jumping, and collision continue to work. | Passed. Walk, sprint, arrow and drag look, a blocked step, and a jump onto the practice platform were exercised in the preview. Physics tests cover landing, sprint speed, and wall collision. |
| Blocks can be targeted, destroyed, and placed reliably. | Passed. Mouse and keyboard edits were exercised. Tests cover reach, vertical rays, exact edge crossings, and negative coordinates. |
| The target has a visible selection outline. | Passed. Screenshots show the black outline on cobblestone and glass. Aiming at the sky cleared it. |
| Placement cannot intersect the player. | Passed in the preview and in automated tests. Tests also cover occupied and out-of-bounds destinations. |
| Edits immediately change collision. | Passed. Removing the block underfoot caused the player to drop one block in the preview. A fixed-step test checks the first physics update after removal. |
| Chunk boundaries update correctly. | Passed. Removing and replacing the glass at x=15 exposed and hid the x=16 neighbor face in the preview. Automated tests check adjoining mesh geometry and boundary invalidation. |
| Every supported visible block has a pixel-art texture. | Passed. The registry test checks each face's atlas tile. Gameplay screenshots were inspected for pixel edges, grass layers, log bark, leaves, and glass. |
| The hotbar supports number keys and wheel input. | Passed. Number selection and wheel wrap from slot 9 to slot 1 were exercised. Unit tests cover both wrap directions and pick-block behavior. |
| The selected block is clearly communicated. | Passed. The highlight and temporary block name were visible. All nine slots fit and stayed centered at 360, 540, and 1280 CSS pixels. |
| Repeated edits remain responsive. | Passed for the browser smoke test. Twelve place/remove pairs at the glass seam left the expected final state. The FPS readout sampled 60 in the test browser. |
| There are no recurring console errors. | Passed for the tested browser session. The captured console contained no warnings or errors. |
| Tests, strict type checking, and the production build pass. | Passed. All 16 tests, `pnpm typecheck`, and `pnpm build` passed. |

The browser smoke test used drag mode. Native desktop pointer lock and performance across devices remain unverified. Glass is sorted by chunk and can show blend-order artifacts when several separate surfaces overlap. The practice staircase passed a physics test with four consecutive jumps from the approach onto the platform.

## Iteration 3 · Procedural world generation and chunk streaming

Implemented. Automated acceptance checks passed. Browser runtime acceptance remains open. The previous milestone was checked before implementation with its 16 tests, strict type checking, and production build. The desktop baseline displayed the practice yard and 60 FPS in an existing drag-mode session. The Iteration 2 browser results above include the earlier full control checks.

| Acceptance criterion | Result |
| --- | --- |
| The game launches successfully. | Not verified in a browser. Production packaging and the preview server startup passed. |
| Terrain is procedurally generated from a seed. | Passed in automated tests. |
| The player spawns safely. | Passed in automated tests for six seeds. The client gates entry on the nine surrounding meshes. |
| The player can explore continuously in multiple directions. | Passed in a DOM-free round trip covering over 250 horizontal blocks and four headings. |
| Plains, forests, mountains, and deserts are recognizable. | Not verified visually. Automated samples confirmed distinct materials, heights, and vegetation density. |
| Trees generate naturally and consistently. | Passed for ground attachment, complete seam-spanning canopies, and deterministic output. Visual inspection remains unverified. |
| Water generates and can be entered and exited. | Passed in the swimming and exploration tests. Water fills terrain below the configured waterline, and Space raises the player above the surface. |
| Chunks load dynamically around the player. | Passed. Tests cover nearest-first ordering, negative coordinates, stale requests, budgets, and duplicate prevention. |
| Distant chunks unload correctly. | Passed. Tests cover hysteresis, data eviction, face invalidation, and GPU handle disposal through a WebGL test double. |
| Terrain is seamless across chunk boundaries. | Passed for generation and exposed-face geometry. Visual seam inspection remains unverified. |
| The player cannot fall through unloaded terrain. | Passed. The player stopped at the signed seam until the adjacent column loaded. |
| Block interaction works across chunk boundaries. | Passed for picking, placing, and removing across loaded seams. |
| Player modifications survive chunk unloading and reloading. | Passed for placed blocks, removed terrain, and modified trees. Restoring the generated material removes the edit record. |
| Identical seeds reproduce identical unmodified terrain. | Passed from full byte comparisons generated in opposite orders. |
| Existing movement, collision, and hotbar behavior continues to work. | Passed in automated tests. Native and fallback browser input remain unverified for this iteration. |
| Performance remains reasonably stable during extended exploration. | Not verified in a browser. See the CPU measurements below. |
| Memory usage stays bounded while exploring unmodified terrain. | Passed for retained voxel arrays and tracked buffer handles in the CPU run. Browser heap and GPU-driver retention remain unverified. |
| The debug overlay displays useful and accurate information. | Not verified in a browser. The underlying chunk counts are checked by tests. |
| There are no recurring console errors. | Not verified. Desktop browser automation stopped before the final gameplay check. |
| Automated tests, type checking, and production build pass. | Passed. 25 tests, strict type checking, and the production build succeeded. |

### Performance measurements

The Iteration 2 CPU baseline rebuilt all nine chunks at a median of 11.6 ms and a 95th percentile of 15.8 ms over 100 warm runs. It produced 15,534 triangles. Iteration 3 was measured over 3,485 simulated frames across 41 chunk centers in Node.js 24. Generation and meshing took a median of 2.5 ms, a 95th percentile of 6.7 ms, and a maximum of 28.0 ms across 1,168 frames with chunk work. The workload and geometry differ between iterations. The measurements exclude GPU upload and draw time.

The streaming run peaked at 99 retained chunks, 180 buffer handles, and 13.8 MB of submitted mesh data tracked by a WebGL test double. It retained zero edit records. Chunk-local arrays avoid world lookups in the mesher, same-material water interiors are culled, and the renderer filters draws by approximate frustum and fog range. Chunk-count budgets and dirty-set deduplication bound work, but tall chunks with exposed walls can still produce CPU spikes. Browser profiling is needed to attribute remaining spikes and evaluate a desktop FPS target.

### Open verification before Iteration 4

Run the manual browser checks in the README. Confirm native pointer lock, F3 metrics, screenshots across all four biomes, waterfront blending and seam visibility, and collect frame timing and memory during steady exploration. Chunk-sorted transparent faces can show blending artifacts. The world uses in-memory edits for the life of the tab.

## Iteration 4 · WildStrata desktop release

Target version 0.1.0. The existing WebGL engine and terrain format are the release baseline.

- 4A — Run the existing game in a sandboxed Electron window and produce Windows x64 artifacts.
- 4B — Persist versioned world snapshots and settings in application data with backup and recovery.
- 4C — Add world management, pause and settings screens, and WildStrata branding.
- 4D — Add day/night and sound, measure runtime behavior, and verify and document the release.
