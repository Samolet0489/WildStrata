# Cairn Field

Cairn Field is a first-person creative voxel sandbox for desktop browsers. Explore a seed-generated world of forests, mountains, plains, deserts, and coastlines. Excavate and build with unlimited blocks and original 16 × 16 pixel-art textures.

## Run locally

Install Node.js 22 or newer and pnpm, then run these commands from the project directory.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm build
pnpm preview
```

Open [Cairn Field on localhost](http://127.0.0.1:4173/). **Enter the field** becomes available once the 3 × 3 spawn area has terrain and meshes. If pointer capture is declined, drag the view or use the arrow keys. Use `pnpm dev` for the source preview. Set `PORT` to change the server port. The session resets on reload.

| Control | Action |
| --- | --- |
| W, A, S, D | Move |
| Mouse or arrow keys | Look |
| Space | Jump on land, hold to swim upward |
| Shift | Sprint or swim faster |
| Left click or Q | Remove the highlighted block |
| Right click or E | Place against the highlighted face |
| 1–9 or mouse wheel | Select a hotbar slot |
| Middle click or R | Pick the targeted material |
| Esc | Pause and release the pointer |
| F3 | Toggle frame timing, coordinates, biome, seed, chunk queues, and triangle count |

The starting slots hold Grass, Dirt, Stone, Sand, Cobblestone, Oak log, Oak planks, Bricks, and Glass. Pick Leaves from trees or Copper from deposits below the surface. Sampling a material selects its existing slot or replaces the current slot. Bedrock protects the foundation. Water stays where it generates and can be displaced by a placed block.

## World settings

The defaults are in [src/settings.js](src/settings.js). The preview accepts a signed 32-bit integer seed and a render radius of 2–8 chunks, for example [seed 16 with radius 3](http://127.0.0.1:4173/?seed=16&radius=3).

| Setting | Default |
| --- | --- |
| Seed | 6138 |
| Sea level | 38, the highest generated water block's Y coordinate |
| Chunk size | 16 × 128 × 16 blocks, 32 KiB of voxel data |
| Load radius | Four chunks in each direction |
| Unload margin | One chunk beyond the load radius |
| Generation budget | One chunk per animation frame |
| Mesh budget | Two chunks per animation frame |
| Noise scales | Continental 220, biome 115, relief 52, detail 19 blocks |

The 128-block height gives mountains room above the waterline and leaves building space above most terrain. Chunk storage is one byte per block. At the default radius the unload bound allows at most 121 chunks, or about 3.8 MiB of voxel arrays. Mesh buffers and edits use additional memory.

## Implementation

[Terrain](src/terrain.js) blends quintic-interpolated seeded noise fields at several scales. Continental elevation produces coasts and enclosed low basins. Blended biome weights shape plains, forest hills, rocky ridges, and dunes. Trees use absolute-coordinate hashes for density, trunk height, and canopy shape. Each chunk inspects roots within two blocks of its edge and clips their canopies to its own array. Spawn searches outward from the origin for dry ground with a clear, gentle approach.

[World](src/world.js) queues missing chunks when the player's chunk changes. A nearest-first queue feeds generation, then loaded chunks enter the mesh queue. Moving the queue center drops obsolete requests and evicts chunks beyond the unload margin. Arrival, eviction, and boundary edits dirty the affected face neighbors. Sparse edit records store the procedural original and the current material by chunk and local cell index. Generation reapplies changes after terrain and structures, and restoring a cell to its procedural value removes its record.

[Player physics](src/player.js), ray picking, and [the mesher](src/mesher.js) run without a DOM. Collision treats unloaded columns as closed. The renderer uploads combined opaque and translucent meshes, culls off-camera chunks, and frees GPU buffers on eviction. Chunk-local vertices and camera-relative offsets keep the rendering coordinates small. Fog meets the sky at the render radius. Transparent faces are sorted by chunk, so overlapping glass and water can show blend-order artifacts.

## Manual verification

1. Start the production preview at seed 6138. Wait for **Enter the field**, then enter. Toggle **F3** and check that pending counts drain and the drawn triangle count changes when you turn.
2. Walk, sprint, jump, and look around. Select **8**, place and remove a brick with the mouse and with **E** and **Q**, and verify that placement into your body is rejected. Try **R**, wheel wrap from **9** to **1**, **Esc**, and resume.
3. From spawn near X 12, Z −8, travel west toward the beach. Enter the water, release Space to sink, then hold it to surface and move up the bank. The mountain ridge is east near X 40, Z 0. Forest is north near X −4, Z −64 and desert near X 0, Z −124.
4. Place a marker near an X or Z multiple of 16 and edit both sides of the seam. Travel until the edited chunk is at least six chunks away along one axis, then return and verify both changes. Watch the loaded count, frame timing, and console during a longer trip.
5. Reload with the same seed to confirm terrain layout repeats and session edits reset. Reload with a different seed to compare terrain and spawn. Test both native pointer lock and drag fallback where available.

All 25 automated tests, strict type checking, and the production build passed. The round-trip test uses the same world and physics code as the client. It crossed signed chunk seams, swam, unloaded the starting area, and recovered placed and removed blocks on return. Browser automation stopped before the Iteration 3 gameplay check. [Acceptance results and CPU timings](ROADMAP.md)
