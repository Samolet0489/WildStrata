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

### Runtime checks carried into Iteration 4

The original Edge production preview subsequently reached gameplay at seed 6138 and radius four. The fallback input mode, material selection, pause, and F3 worked. The legacy preview requested an absent favicon once. Automated coverage includes the four biomes, water, seams and chunk eviction. The desktop checks below cover the carried-forward engine. Extended browser memory profiling and visual inspection of every biome remain open.

## Iteration 4 · WildStrata v0.1.0 desktop release

The release preserves the Iteration 3 generator as terrain version 1. The Electron shell, atomic local storage, game interface, and atmosphere are implemented. Release evidence is scoped to Windows x64 and the test machine.

| Acceptance criterion | Result |
| --- | --- |
| WildStrata identity and version | Pass. The game, package metadata, local imagery, icon, and desktop window use WildStrata branding. |
| Standalone desktop launch | Pass for a direct final portable smoke test that entered a world and saved on quit. Local Windows Application Control blocked later portable launches and the exact final unpacked executable. The preceding unpacked candidate and the final code running in Electron both passed the full restart scenario. |
| Production independence from a browser, Node installation, and development server | Pass. The package embeds Electron and loads the game from its own application protocol. Production resource inspection showed only bundled URLs. |
| Essential offline play | Pass with renderer offline emulation during gameplay and saves. Physical network disconnection was not tested. |
| Windows installer or portable executable | Pass. Produced the final MSI installer, portable executable and unpacked game. |
| Fullscreen and windowed modes | Pass. The desktop test toggled fullscreen, checked viewport size, and returned to windowed mode. |
| Procedural terrain generation | Pass. Seed and terrain version were preserved on load. Original deterministic tests pass. |
| Chunk streaming | Pass. Movement crossed from chunk 0/−1 to −1/0 and drained the pending queues. Budget and unload tests pass. |
| Block placement and destruction | Pass. The packaged test used Q and E and wrote both air and brick differences to disk. |
| Player movement and collision | Pass. The packaged scenario moved across signed seams and into water. Fixed-step movement, jump, blocked placement and unloaded collision tests pass. |
| Existing biomes, trees, and water | Pass for automated biome, tree and swimming tests. The game capture shows coastline, trees and rocky slopes. |
| Existing hotbar behavior | Pass. Digit selection and restored brick selection were checked in the packaged scenario. Wheel wrapping and pick-block are covered in tests. |
| Multiple independent worlds | Pass. Two worlds were created and checked for separate edits. |
| World saves and loads | Pass. Manual save, save to menu, and save on quit ran in the packaged scenario. |
| Edits survive full restart | Pass. The placed brick and removed terrain were present in the original world snapshot after restart. |
| Player state restoration | Pass. Player position, orientation, inventory and selected slot persisted across restart. |
| Autosave | Pass. The packaged run wrote a newer clock value at the configured 10-second interval. |
| Save failure surfaced and recoverable | Pass. An attempted write to a blocked path left the game paused with a visible error. A subsequent save succeeded after restoring the path. |
| Deletion confirmation | Pass. Cancel preserved both worlds. Confirm removed the selected world from the active list. |
| Persistent settings | Pass. Render distance, mute, and autosave interval were changed. The first two were read back after restarting. |
| Main menu | Pass. The package showed the original terrain backdrop and opened the create, play and settings flows. |
| World selection | Pass. Created worlds were listed and the original world reopened after restart. Rename is covered in storage tests. |
| Pause menu | Pass. Escape, resume, save, return to menu and quit were exercised. Focus loss paused the desktop test session. |
| World switching and resource release | Pass for tracked WebGL buffers and shader programs, both of which returned to zero after both exits. GPU-driver memory and long-session heap retention were not profiled. |
| Day and night cycle and clock persistence | Pass. Runtime time advanced while playing, remained unchanged across paused saves, and was restored. Automated checks cover wrapping, twilight and nighttime light levels. |
| Basic sound effects | Pass for synthesis and instance generation in the packaged session. Physical audio output was not independently measured. |
| Consistent visual presentation | Pass for inspected main menu, HUD and original terrain captures. |
| Recurring runtime errors | Pass within the unpacked end-to-end run. No renderer errors were captured. |
| Automated tests | Pass. 36 tests include all 25 original tests. |
| Type checking | Pass for renderer and desktop sources. |
| Production build | Pass for Vite and the compiled Electron main and preload. |
| Production browser preview | Pass in Edge. Created and entered a world, moved across a seam, changed slots, paused, and saved to browser storage. The fallback controls worked and no renderer errors were captured. |
| Desktop packaging | Pass for MSI and portable packaging with the local configuration. The standard NSIS setup executable is blocked by this host's policy. |
| Repository documentation | Pass. README, instructions, changelog, attribution and CI use the new project identity. |
| Existing Git history | Pass. Work is on `feature/desktop-release` descending from Iteration 3 commit `ee4dd8a`. |

### Performance on the test machine

The Edge Iteration 3 production preview at seed 6138 and radius four reported 60 FPS and 16.7 ms mean frame time at spawn, with 81 loaded chunks. The packaged WildStrata run on the same AMD Radeon 680M using ANGLE/D3D11 also reported 60 FPS and 16.7 ms mean at spawn and during a short coastward trip. Observed half-second samples reached 16.8–17.3 ms maximum in the packaged run and up to 17.5 ms in the baseline. These are display-refresh-limited samples at comparable seed and radius. The windows had different drawable sizes, and the numbers do not establish an uncapped throughput comparison.

The packaged route reached 99 loaded chunks with empty generation and mesh queues. Renderer JavaScript heap samples at spawn ranged from about 12 to 24 MB across unpacked runs and exclude Electron's other processes and GPU allocations. A repeat unpacked launch reached the menu in 0.47–0.60 seconds on the test machine. The first launch during packaging took about 18.7 seconds. A cold launch of the final self-extracting portable executable reached the menu in 29.87 seconds. Forty warmed filesystem saves with three sparse edits took 9.56 ms median and 12.34 ms at the 95th percentile, including backup and primary replacement. Total process memory, sustained exploration, and other graphics adapters were not benchmarked.

### Packaging verification

- `pnpm dist:win` produced both NSIS and portable artifacts for the initial desktop milestone. On the final build, local Windows Application Control blocked Electron Builder's generated NSIS helper. The final artifacts use the portable target and the MSI alternative.
- WiX ICE validation could not run under this machine's Windows policy. The local build uses `-sval` to compile the MSI. The standard MSI command and CI leave ICE validation enabled. Windows Installer opened the final MSI database and reported WildStrata 0.1.0 with three embedded cabinets.
- The unsigned MSI is 121.85 MiB. The unsigned portable executable is 106.26 MiB. The unpacked executable is 238.82 MiB, with 358.32 MiB in its full directory.
- The Windows Code Integrity log recorded signing-policy blocks on subsequent portable launches and on the final unpacked executable. Installer execution and CI remain unverified. Manual testing on a clean Windows machine is pending before release.

### Next iteration proposal

After the 0.1.0 manual release review, prioritize a signed Windows build and long-session profiling on multiple GPUs. Preserve terrain v1 compatibility and add in-game backup management before changing world generation.

## Iteration 5 · Stability, survival and crafting

### Milestone 5A · Comprehensive bug testing and stabilization

Started from the completed Iteration 4 release commit on `feature/survival-foundation`. The stabilization changes address graphics context recovery, shutdown after a settings write error, low-frame-rate movement, and obstructed player positions in v1 saves. The [regression report](BUG_REPORT.md) records reproduction steps, validation results, and outstanding checks.

| Area | Result |
| --- | --- |
| Regression coverage | 38 automated tests passed, including signed 32-bit seed endpoints, ceiling and corner collision, and player position recovery. Strict type checking and production and desktop builds passed. |
| Desktop and preview | Both unpacked packages passed standalone startup, offline emulation, and the save-and-restart scenario. The rebuilt package passed native window checks, forced graphics recovery, and shutdown after a settings error. Edge passed the production controls smoke test and at 15 FPS walked within 0.07 blocks of the 60 FPS result over two seconds. |
| Terrain and data compatibility | V1 terrain, block IDs, sparse edit records, and atomic save recovery remain compatible. |
| Performance | The radius 4 CPU test peaked at 98 chunks with 5.93 ms p95 chunk work, and the rebuilt Edge preview sampled 60 FPS on the test machine. The radius 8 CPU run retained at most 313 chunks. See the report for workload and hardware limits. |

Milestone 5A was verified again before Milestone 5B began: its 38 tests, strict type checking, and the production build passed.

### Milestone 5B · Survival foundation

Implemented on `feature/survival-foundation`. Terrain v1, block IDs, and the sparse edit records are unchanged. The save format moved to version 2 with an explicit in-memory upgrade from version 1.

| Acceptance criterion | Result |
| --- | --- |
| Worlds are created as Survival or Creative, and keep their mode. | Pass. Created both modes in the production preview, and the world list labels each one. Storage tests reject unknown modes and mode changes during a save. |
| Version 1 saves stay playable. | Pass in tests. A written version 1 file opens as a Creative world with its nine hotbar materials, edits and pose, then saves as version 2. |
| Survival uses a 36-slot inventory with stacks of 64, and placement consumes blocks. | Pass. Tests cover stacking, overflow, a full inventory, consumption, moves, swaps, merges and pick-block from the backpack. In the preview, placing emptied the dirt stack and the counts updated. |
| Mining takes time by material, shows progress, and yields drops. | Pass. Tests cover hardness timing, restarting on a new target, unbreakable bedrock, and the drop table. In the preview, holding Q mined grass and dirt, stone showed the crack overlay, and drops reached the hotbar. |
| The inventory screen moves, swaps and combines stacks. Creative offers a material palette. | Pass. The preview moved cobblestone to the backpack and back and chose copper from the Creative palette. The screen fit at 375 CSS pixels. |
| Fall damage, air, drowning and recovery work. | Pass. Fixed-step physics tests cover a safe jump, a 9.5-block fall, a safe water landing, air depletion, repeated drowning damage, refilling and recovery. In the preview, the air meter drained in the sea west of spawn, then health fell one heart per second. |
| Death returns the player to the spawn with the inventory. | Pass. The preview showed the death screen after drowning. Respawn returned to 12 / 43 / −8 with full health and the same hotbar. |
| Creative breaks instantly, places without consuming, and takes no damage. | Pass. In the preview, three presses removed three blocks, the hotbar stayed unchanged after placing, and the vitals were hidden. |
| Inventory, health and air persist. | Pass. Save and Quit, then Play restored the stack counts and position in the preview. Storage tests round-trip stacks, health and air. |
| Tests, type checking, and production and desktop builds pass. | Pass. 52 tests, including the 38 earlier tests, both type checks, the Vite build, and the Electron main and preload compile passed. |

Three earlier tests were updated for the new formats. The hotbar test now uses the creative inventory, a storage test writes the version 2 player record, and the incompatible-version check uses format 3. The renderer disposal test includes the crack buffer.

The preview checks used drag mode with dispatched keyboard events in the built-in browser pane, which sampled 27–30 FPS. These samples are not comparable with the earlier Edge and desktop measurements at display refresh, and frame time was not profiled. The packaged desktop game, native pointer lock, physical mouse-hold mining, and fall damage in a real session were not exercised. Fall damage is covered by the physics tests. Dropped items are added directly to the inventory, without item entities in the world. Version 1 worlds are upgraded only in memory until their next save, and the backup written at that save also uses version 2.

### Launcher for Smart App Control

On the development PC, Windows 11 Smart App Control is enforcing. The Code Integrity log recorded blocks on the unsigned setup executable and on the `WildStrata.exe` that the portable executable extracts. `pnpm dev:desktop` failed with `spawn UNKNOWN`, because Electron's executable is unsigned too. Paid code signing was ruled out for a personal project.

The launcher (`launcher/`) serves the built game from Node.js on a random `127.0.0.1` port and opens it in an Edge app window with its own browser profile. It reuses the Electron `WorldStore`, so worlds keep atomic writes, backups and recovery. The API checks the host, the origin, a per-launch token written into the page, and the window's claim. Only one window can use the worlds at a time. A lock file stops a second server, and the server stops after the window closes, after Quit Game, or when a claim goes five minutes without a heartbeat. Electron packaging is unchanged.

| Check | Result |
| --- | --- |
| Tests, type checking, and production and desktop builds pass. | Pass. 61 tests, including 9 launcher tests for static serving, path and host checks, origin and token checks, one window at a time, the world file round trip, malformed calls, and shutdown after close, reload and quit. Type checking now covers `launcher/`. |
| The game runs in its own window with Smart App Control on. | Pass. The background launcher opened an Edge app window titled WildStrata with its own taskbar entry and no address bar. The page connected within a second. |
| Worlds are saved as files. | Pass. Through the launcher server, a Survival world was created, saved with a backup, and closed with Quit Game, which saved, closed the window and stopped the server. A scratch data folder was used. |
| The launcher stops with the window. | Pass. Closing the Edge window stopped the server within a second and removed the lock file. |

Not verified: the close confirmation while a world is open in Edge, pointer lock and mouse mining in the Edge window, the shortcut itself, Chrome as the fallback browser, and sharing worlds with the Electron build in practice.

### Milestone 5C · Crafting and tools

Implemented on `feature/survival-foundation` after checking 5B against its acceptance criteria. Terrain v1 and the existing block IDs 0–13 are unchanged. The workbench is block 14. Items that are not blocks use IDs from 256: handle 256, timber pick 257, stone pick 258, copper pick 259. Saves moved to format version 3.

| Acceptance criterion | Result |
| --- | --- |
| The inventory screen lists recipes with their ingredients and state, and crafts on selection. | Pass. In the preview, the list showed six recipes with original icons. Crafting planks twice, then handles, then a workbench left exactly 2 logs, 2 planks, 4 handles and 1 workbench. Recipes without enough materials read "Missing materials". |
| A placeable workbench unlocks the pick recipes. | Pass. The placed workbench rendered with its original top and side textures. Using it with E opened the Workbench screen, where the stone pick changed from "Needs a workbench" to "Ready to craft". Tests cover the refusal away from a workbench. |
| Picks speed up stone-type blocks and decide what drops. | Pass. Tests cover the break times for every pick and tier, and the drops. In the preview, the stone pick broke cobblestone in under a second and collected it. By hand, the same block took about ten seconds, dropped nothing, and showed "Cobblestone needs a pick to collect." |
| Picks wear out and show their remaining uses. | Pass. Tests wear a timber pick through all 48 uses until it disappears, and confirm that other blocks do not wear it. In the preview, the slot read "Stone pick, 119 of 120 uses left" with a 99% bar. |
| Crafting never loses items. | Pass in tests. A result with no room leaves the inventory unchanged, and using up a whole stack frees its slot for the result. |
| Saves keep tools and their wear, and older worlds still open. | Pass. Save and Quit wrote format 3 with `[258, 1, 1]` for the stone pick and the workbench in the world edits. A version 2 Survival world opened and autosaved as version 3. Tests reject tool stacks with a count above one, missing or out-of-range wear, and unknown items, and reject tools or workbenches in version 2 files. |
| Creative is unchanged apart from the new block. | Pass. The Creative inventory hides crafting and lists the workbench in its palette. |
| Tests, type checking, and production and desktop builds pass. | Pass. 73 tests, including 12 new crafting tests, both type checks, the Vite build, and the Electron main and preload compile. |

Four earlier tests were updated for the new rules: stone mined by hand takes five times longer and needs a pick to drop cobblestone, the harvest result reports `unsuited` and `broke`, and saves are now written as version 3. The play-test also found that pressing the place control with an empty hotbar slot started mining, a bug present since 5B. The place control now has its own handler, and an empty hand does nothing.

The preview checks used drag mode with dispatched keyboard events in the built-in browser pane. A test world was given starting materials by editing its browser save, so tree-cutting at the start was not exercised in this milestone. The copper pick, mining copper in a real session, a pick wearing out in play, the crafting list at phone widths, and the packaged and launcher builds were not exercised. Bricks and glass still cannot be made in Survival.

### Milestone 5D · Food, hunger and creatures

Implemented on `feature/survival-foundation`. Milestone 5C was verified again before 5D began: its 73 tests, strict type checking, and the production build passed. Terrain v1 and block IDs 0–14 are unchanged. Food items continue the item IDs: wild berries 260, raw haunch 261, raw fowl 262. Saves moved to format version 4.

| Acceptance criterion | Result |
| --- | --- |
| Survival shows a food meter beside health. Walking, sprinting, jumping, mining, attacking and healing use up food over time. | Pass. Tests cover exhaustion, the slow drain at rest and the cost of healing. In the preview, the meter showed ten icons under the hearts and fell from 9.5 to 8.5 icons while walking, jumping and striking. |
| Health regenerates only while the food meter is nearly full. Sprinting stops when it runs low. An empty meter costs health down to half a heart, but never knocks the player out. | Pass in tests: no regeneration below nine icons, no sprint at three icons or fewer, and starvation stopping at one half heart. |
| Wild berries drop from leaves, and creatures drop raw meat. Using a held food with the place control eats it when the player is hungry. | Pass. Tests cover the berry roll, eating, refusing when full, and non-food items. In the preview, a defeated mossback put a raw haunch in the hotbar, and eating it filled the meter from 8.5 to 10 icons and used it up. |
| Two original passive creatures roam the surface: the mossback on grassland and in forests, and the pebblefowl on plains, mountains and sand. They wander, step up single blocks, swim, and flee when struck. | Pass. Both rendered with their original models and textures in the preview, wandered and climbed hills. Tests cover wandering for 90 seconds, a one-block step, a two-block wall and falling. |
| Creatures spawn near the player on loaded terrain, stay within a fixed cap, never enter unloaded chunks, and are released when their chunk unloads or the world closes. | Pass. The preview reached the cap of ten in each world. Tests cover suitable ground, biomes, the cap, unloaded chunks, distance and clearing. |
| The break control strikes the nearest creature in reach before a block behind it. Picks hit harder. Struck creatures flash, are knocked back, and drop their meat into the inventory when defeated. | Pass. In the preview, two stone-pick strikes defeated a mossback and used two of the pick's uses. The first strike sent it fleeing, and a struck mossback flashed red. Tests cover ray picking, damage, knock-back and drops. |
| Food and hunger persist. Version 3 and earlier worlds open with a full food meter, and version 3 files cannot hold food items. Creative has no hunger. | Pass. The 5C test world, saved as version 3, opened in the preview with a full meter and autosaved as version 4. After a reload the meter read 9.5 icons as saved. A Creative world hid the vitals and still spawned creatures. Tests cover validation and upgrades. |
| Tests, type checking, and production and desktop builds pass. | Pass. 94 tests, including 21 new hunger and creature tests, both type checks, the Vite build, and the Electron main and preload compile. |

Nine earlier tests were updated for the new formats: saves are written as version 4, players carry food and exhaustion, harvest results report the bonus item, and the renderer disposal test includes the creature buffer. Diagnostics (F3) now show the facing angles and the nearest creature, which the play-test used to aim.

The preview checks used drag mode with dispatched keyboard events in the built-in browser pane. They sampled 60 FPS with ten creatures while the pane was in view, and 30 FPS while it was partly hidden. These samples are not comparable with the earlier Edge and desktop measurements, and frame time was not profiled. Not exercised in play: finding berries in leaves, starvation, the sprint cut-off, a pebblefowl drop, striking with a bare hand, creatures in water, the packaged and launcher builds, native pointer lock, and mouse strikes. Creatures are not saved: they spawn again near the player after loading. Small dark triangles on some sand surfaces also appear in the 5C build, so they predate this milestone. They are recorded as a known limit.

### Milestone 5E · Furnace, cooking and smelting

Implemented on `feature/survival-foundation`. Milestone 5D was verified again before 5E began: its 94 tests, strict type checking, and the production and desktop builds passed. Terrain v1 and block IDs 0–14 are unchanged. The furnace is block 15, and roast haunch and roast fowl are items 263 and 264. Saves moved to format version 5.

| Acceptance criterion | Result |
| --- | --- |
| A furnace is crafted from cobblestone at a workbench, placed, and opened with the place control. | Pass. In the preview, the recipe read "Needs a workbench" in the inventory and "Ready to craft" at a placed workbench. Crafting used 8 cobblestone, and the placed furnace opened its own screen with crafting hidden. |
| The furnace screen has input, fuel and output slots, moves stacks to and from the inventory, and shows cooking progress and the remaining fuel. | Pass. The preview moved dirt and a log in, refused the stone pick as fuel with a notice, collected bricks, and showed the flame and arrow. Tests cover merging, swapping, refusals, and collecting into a full inventory. |
| Logs, planks and handles burn for set times. A furnace cooks raw meat into roast meat that restores more food, smelts sand into glass and cobblestone into stone, and fires dirt into bricks. | Pass. Tests cover every recipe and fuel, and exactly three items from one log at uneven frame rates. In the preview, dirt fired into bricks. |
| Furnaces keep working while the world is open, away from the player and with the screen closed. Output stops when the output slot is full or holds a different item. | Pass. In the preview, a brick was made while the screen was closed and the player was playing. Tests cover a full or mismatched output, which leaves the fuel unused. |
| Breaking a furnace returns its contents to the inventory. No contents are lost unless the inventory is full. | Pass. Breaking the furnace with a pick returned the furnace, 24 dirt and a brick. |
| Furnace contents and progress persist. Version 4 and earlier worlds open with no furnaces, and version 4 files cannot hold furnaces or roast meat. | Pass. The 5D test world, saved as version 4, opened and saved as version 5. A save during a burn wrote the contents, 7.66 of 8 seconds of fuel and 0.34 seconds of progress, and the furnace reopened with them after a reload. Tests reject misplaced, repeated and malformed furnaces. |
| Tests, type checking, and production and desktop builds pass. | Pass. 106 tests, including 12 new furnace tests, both type checks, the Vite build, and the Electron main and preload compile. |

The play-test found that a log made two items and left the third unfinished, because heat past a finished item was dropped. Progress now carries over, and a test steps a log through uneven frame times. Five earlier tests were updated for format 5: saves are written as version 5, and fixtures for older versions leave out the furnace list.

The preview checks used drag mode with dispatched keyboard events and clicks in the built-in browser pane, at 60 FPS. Not exercised in play: cooking meat or smelting sand and cobblestone, a full result slot, furnaces far from the player, a full inventory when breaking a furnace, the screen at phone widths, the packaged and launcher builds, and native pointer lock. Fuel left burning in a broken furnace is lost. Furnaces do not work while the game is paused or the world is closed, and a burning furnace has no light or animation in the world.

### Milestone 5F · Controls, crouching and dropped items

Implemented on `feature/survival-foundation`. Milestone 5E was verified again before 5F began: its 106 tests passed, and type checking and the production and desktop builds passed at its commit. Terrain v1, block IDs 0–15 and item IDs 256–264 are unchanged. Saves moved to format version 6.

| Acceptance criterion | Result |
| --- | --- |
| Shift crouches: the player moves slowly with a lower view, cannot walk off a ledge while standing on it, and stands up again only where there is room. | Pass. In the preview, 0.8 seconds of crouched walking covered 1.04 blocks against 3.35 walking. Tests cover the view height, both ends and both sides of a ledge, falling off once standing, and staying crouched where a standing body would not fit. |
| Ctrl sprints, and the Toggle sprint setting now applies to Ctrl. A double tap of W sprints until W is released, for hosts where Ctrl+W closes the window. | Pass. In the preview, 0.8 seconds covered 4.88 blocks with Ctrl and 5.02 with a double tap, against 3.35 walking. Two taps 0.4 seconds apart walked. Ctrl with Shift crouched. The toggle setting was not exercised. |
| E opens and closes the inventory, and I still works. The mouse mines, strikes, places and uses. R still picks a block. | Pass. In the preview, E opened the inventory even with a furnace placed nearby, and a second E closed it. |
| Q drops one of the held item and Ctrl+Q the whole stack, thrown ahead of the player. Dropped items fall, float in water, can be picked up by walking over them after a short delay, and disappear after five minutes on loaded terrain. Creative players cannot drop items. | Pass. In the preview, Q left 23 dirt and Ctrl+Q emptied the slot. Bricks, dirt and a handle rested on the shaft floor as a cube and an icon, and every item came back after the delay. Tests cover the throw, the landing, the delay, floating, merging, partial pickup into a full inventory, the five-minute limit, and Creative. |
| Mined blocks, creature meat, furnace contents and collected results that do not fit in the inventory land on the ground instead of being lost. | Pass for mined blocks, bonus drops, creature meat and broken furnaces, by code review and type checking. A furnace result that does not fit stays in the furnace, as before. None of these was exercised in play. |
| Dropped items persist in saves, stay still while their chunk is unloaded, and are bounded in number. Version 5 and earlier worlds open with none. | Pass. The 5E test world opened from version 5 and saved as version 6 with a brick on the ground, which was picked up after a reload. Tests cover unloaded items, the 512-item limit, round trips with tool wear, and malformed or misplaced records. |
| Tests, type checking, and production and desktop builds pass. | Pass. 116 tests, including 10 new control and dropped-item tests, both type checks, the Vite build, and the Electron main and preload compile. |

Four movement tests that held Shift to sprint now pass the sprint flag directly, and six save tests moved to format 6. A fully crouched player cannot fit under a whole block where a standing one cannot, so the headroom check matters only partway up or down a block, such as during a fall or a swim.

The preview checks used drag mode with dispatched keyboard events in the built-in browser pane, at 60 FPS, in the 5E test world and a new Survival world with seed 4242. Not exercised in play: the crouch ledge guard, placing against a workbench while crouched, Toggle sprint, items floating in water or despawning, the overflow drops, the 512-item limit, native pointer lock, and the packaged and launcher builds. Ctrl+W still closes a browser tab or the Edge launcher window, and the launcher asks first. Dropped items are drawn with the creature shader, with no lighting of their own.

### Milestone 5G · Light, torches, armor and the gloamer

Implemented on `feature/survival-foundation`. Milestone 5F was verified again before 5G began: its 116 tests passed, and type checking and the production and desktop builds passed at its commit. Terrain v1, block IDs 0–15 and item IDs 256–264 are unchanged. The torch is block 16, and charcoal and the copper armor are items 265–268. Saves moved to format version 7.

| Acceptance criterion | Result |
| --- | --- |
| Faces are lit by sky light, which fills open air and spreads up to 14 blocks into covered space, and by block light from torches. Caves are dark. Night dims sky light but not torch light. Creatures and dropped items are lit where they stand. | Pass. Tests cover open sky, a closed room, the fall-off under a roof, torch light across a chunk border and its stop at walls, and the packed light on mesh faces. In the preview, daytime terrain looked as before with sky light 15, and at night a torch lit the ground around it in warm light, with block light 12 one block away. The terrain has no natural caves, so darkness underground comes from dug tunnels. |
| Lighting is computed with each chunk mesh, within the per-frame mesh budget, and an edit relights only its chunk and the eight around it. Unloaded neighbors block light. Light data is released with its chunk. | Pass. In Node on the radius-4 test world, lighting took 1.0–1.1 ms per chunk once warm (1.7 ms cold), within 1.8–2.0 ms for the whole mesh. Two meshes a frame remains the budget. Tests cover the nine-chunk remesh on a light change and the single-chunk remesh otherwise. The preview held 60 FPS. |
| Logs smelt into charcoal, which also burns. A handle and charcoal make four torches without a workbench. A torch stands on top of a solid block, breaks at once, gives light 14, and drops when the block under it is removed. | Pass. In the preview, the inventory crafted four torches from a handle and charcoal, and a torch placed on grass gave light. Tests cover the smelting, the fuel, placement on stone, refusal on glass and against a wall, and the fall when the block below is removed. |
| A copper helm, mail and boots are crafted from copper at a workbench and worn in three armor slots in the inventory, or put on with the place control. Armor points show above the hearts, reduce creature damage, wear with each hit taken, and break. | Pass. In the preview, the helm went on through its armor slot, the mail and boots by right-clicking, and boots were refused in the body slot with a notice. Seven points showed above the hearts. Each gloamer strike then cost half a heart instead of 1.5 hearts, and five hits left the helm at 85 of 90. Tests cover swapping, refusals, the reduction, wear and breaking. |
| The gloamer, an original hostile creature, spawns in Survival only, in darkness: on the surface at night or in unlit caves, away from torches and the player. It chases a nearby player, strikes for 1.5 hearts a second before armor, can be struck and defeated, and fades away in daylight under open sky. | Pass. In the preview at night, gloamers spawned, chased and struck. Three copper pick strikes took one from 12 to 7 to 2 and defeated it. With a one-minute day, two gloamers spawned before dawn and faded once daylight passed 0.5. The death screen read "A gloamer caught you." Tests cover the darkness rule, torches, the cap, chasing, the strike rate, not fleeing, no drop, and fading. |
| Armor persists. Version 6 and earlier worlds open with empty armor slots, and older files cannot hold torches, charcoal or armor. | Pass. The 5F test world, saved as version 6, opened and saved as version 7 with empty armor, and later saved the worn set with its wear. Tests reject misplaced and worn-out armor, and torches, charcoal and armor in version 6 players, edits and furnaces. |
| Tests, type checking, and production and desktop builds pass. | Pass. 132 tests, including 16 new light, torch, armor and gloamer tests, both type checks, the Vite build, and the Electron main and preload compile. |

The first night of the play-test killed the player within ten seconds: six gloamers spawned at once and piled on. The cap fell from six to four, spawn attempts from every second to every three seconds, and the chase speed from 3 to 2.6 blocks a second. A knocked-out player was also killed again at the spawn, so gloamers now lose the trail and are released when the player is knocked out. Twelve earlier tests were updated for format 7, the armor field, the gloamer, and the packed shade value.

The preview checks used drag mode with dispatched keyboard and pointer events in the built-in browser pane, at 60 FPS, in the 5F test world, which was given torches, charcoal, armor and a copper pick, and set to night, by editing its browser save. The synthetic pointer events caused `setPointerCapture` errors from the test script; the game logged no errors of its own. Not exercised in play: smelting charcoal, a torch falling when its block is mined, dug tunnels, armor breaking, a gloamer in a tunnel, the packaged and launcher builds, and native pointer lock. Light is per face, without smoothing, and a placed torch takes up to a few frames to light neighboring chunks. Torches stand only on top of blocks. Gloamers find no path around obstacles, and they wait at a ledge they will not drop from.

### Milestone 5H · Stabilization and the v0.2.0 release

Implemented on `feature/survival-foundation`. Milestone 5G was verified again before 5H began: its 132 tests, both type checks, and the production and desktop builds passed at commit `2e633bf`. No game content, block or item IDs, terrain version or save format changed in this milestone.

| Acceptance criterion | Result |
| --- | --- |
| The game, the F3 overlay, the menu footer, package metadata and the installer names read 0.2.0 from one source. | Pass. `package.json` holds the version. Vite passes it to the menu footer and the F3 overlay, and Electron Builder named the files `WildStrata-Setup-0.2.0.msi` and `WildStrata-Portable-0.2.0.exe`. The MSI database reports WildStrata 0.2.0.0. The preview and all three builds showed v0.2.0. |
| The MSI, portable and unpacked Windows builds are produced. Each is launched where Windows allows it, and blocks by Windows policy are recorded. | Pass for the portable and unpacked builds, which were played. The MSI was built and its database read, but it was not installed. Smart App Control was off on the test PC during this milestone, and the Code Integrity log recorded no blocks. |
| The Edge-window launcher plays a Survival world from files: create, play, save, quit, and reopen, with a version 6 or earlier world from files upgraded to version 7. | Pass. The unpacked build, the portable build, and the launcher's own server with its Edge app-window arguments each passed the same scenario in a fresh data folder. A version 1 world saved by the 0.1.0 package opened as Creative and was written as version 7 with empty armor and a backup. A new Survival world was created, three dirt were mined with the held mouse button, and Quit Game saved and closed the game with exit code 0, or closed the Edge window and stopped the launcher server. After a restart the world reopened with its dirt. No renderer errors were logged. |
| Features not yet exercised in play are checked: smelting charcoal, a torch dropping when its block is mined, a dug tunnel growing dark, armor breaking, a gloamer in a tunnel, the crouch ledge guard, and Toggle sprint. Faults found are fixed with tests. | Pass in the preview. Two logs became two charcoal in 20 seconds over planks. Mining a furnace with a torch on top returned the furnace, its eight charcoal and the torch, and block light at the spot fell from 11 to 0. A shaft and a stepped tunnel fell to sky light 0 thirteen blocks from the shaft, which matched the same tunnel lit in Node. A helm with one hit left broke on a gloamer strike with the notice "Your copper helm broke.", and armor fell from 7 to 5 points. In daylight a gloamer spawned in a dark room carved under the surface, after a few minutes at the expected chance of about 4% an attempt. Crouching forward for 2.5 seconds stopped at the edge of a shaft. With Toggle sprint on, one Ctrl press sprinted forward 2.7 blocks in the time a walk covered 2.0, and a second press walked again. The one fault found was the furnace screen, which did not list charcoal as fuel. |
| Performance with lighting is measured: frame rate in play, chunk generation and meshing time, and heap, at radius 4 and 8, against the earlier figures. | Pass. See below. |
| README, roadmap, changelog and the 0.2.0 release notes describe Iteration 5. Tests, type checking, and production and desktop builds pass. | Pass. The changelog collects Iteration 5 under 0.2.0. 132 tests, both type checks, the Vite build and the Electron main and preload compile pass. |

### Performance with lighting

The packaged unpacked build on the AMD Radeon 680M test machine held 60 FPS at radius 4 and 8, entering a world, standing, and sprinting with jumps about 100 blocks across new terrain. The slowest half-second samples were 17.7 ms at radius 4 and 18.1 ms at radius 8, against 16.8–17.3 ms in the 0.1.0 package. The radius 8 world loaded all 289 chunks within about four seconds of entry, and peaked at 322 while sprinting. The renderer JavaScript heap ranged from 16 to 20 MB at radius 4 and from 31 to 39 MB at radius 8, against 12–24 MB at radius 4 for 0.1.0.

The Iteration 5 CPU benchmark, rerun with lighting in Node.js 26, gave these chunk-work times per frame with work, against the 5A figures without lighting:

| Radius | Frames with chunk work | CPU median / p95 / max | 5A median / p95 / max | Peak chunks | Peak buffer handles / submitted data |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 | 1,309 | 3.77 / 5.73 / 30.41 ms | 3.50 / 8.75 / 28.46 ms | 34 | 53 / 6.41 MB |
| 4 | 1,815 | 3.66 / 5.56 / 11.28 ms | 3.10 / 5.93 / 23.36 ms | 98 | 145 / 12.42 MB |
| 8 | 2,100 | 3.58 / 5.38 / 13.15 ms | 2.46 / 4.89 / 18.78 ms | 313 | 454 / 31.07 MB |

Lighting adds about 0.3–1.1 ms to the median frame with chunk work, and the vertex data is the same size, because light is packed into the existing vertex value. Forty warm desktop-store saves took 7.79 ms median and 9.43 ms at the 95th percentile.

### Verification notes

The packaged and launcher runs were driven through the Chrome DevTools protocol with dispatched input and focus emulation. The game pauses when its window loses focus, which other windows on the test PC caused in early runs, and F3 is a saved setting, so the overlay must be checked before toggling it. The preview checks edited the 5F test world in browser storage to set the time, the inventory, worn armor and positions, and carved the dark room as sparse edits. Moving the player by script once caused a fall knock-out, which was a test artifact. A benchmark cleanup also removed an older ignored `release/qa/iteration5-save-*` folder from 5A.

Not verified: installing the MSI, a clean Windows machine, Smart App Control on, native pointer lock, physical audio, other graphics adapters, and long sessions. The gloamer underground was seen spawning but not fought. The portable build reached the menu 14 seconds after a cold start.

### Next milestone proposal

Proposed after the 0.2.0 release review. Candidates are terrain v2 with caves and ore veins, which would give light, torches and gloamers a natural place underground and must keep v1 worlds unchanged; wall torches and smoother light; and gloamer pathfinding with a reward for defeating one.

## Iteration 6 · Underground

Iteration 6 builds out the world below the surface so the light, torches, armor and gloamer from Iteration 5 have a place to matter. Planned order: 6A terrain v2 with caves and ore veins, 6B gloamer pathfinding and a reward for defeating one, and 6C wall torches and smoother light.

### Milestone 6A · Terrain v2: caves and ore veins

Implemented on `feature/terrain-v2`, started from the v0.2.0 release commit `fa1a44f`. Before work began, the 132 tests, both type checks and the production build passed on `main`. Block IDs 0–16 and item IDs 256–268 are unchanged.

| Acceptance criterion | Result |
| --- | --- |
| New worlds use terrain v2. Worlds made with terrain v1 keep generating byte-identical chunks and spawns, checked against fingerprints recorded before the change, and stay on v1 when saved. | Pass. Four chunks and the spawn for each of seeds 6138, 0, −2147483648 and 2147483647 were fingerprinted from the 0.2.0 generator before any change, and a test checks them on every run. `Terrain` takes the version beside its settings and defaults to v1. Version 1–7 saves read as terrain v1 and are written back with `terrainVersion: 1`. |
| Caves: winding tunnels and larger caverns are carved from absolute coordinates, independent of chunk load order. They keep the bedrock floor, never open into the sea or a lake, and reach the surface only through occasional dry entrances. Trees and the spawn never stand over carved ground. | Pass. Tunnels follow where two 3D noise fields cross their middle, and caverns where a third is high, both sampled on a 4-block lattice at absolute coordinates. Each tunnel cell opens two cells above it, so passages are at least three blocks tall. Caves stay above height 4 and at least five cells under the lowest neighboring surface, except at entrance zones above sea level. Tests check that single-cell queries match generated chunks, that layers 0–3 stay solid, that no cave cell touches water, that over 90% of cave floors have three cells of headroom, and that trunks and the spawn stand on solid ground. About 6% of underground cells open at seeds 0 and −2147483648, and 10% around the 6138 spawn, which sits over a cavern band. |
| Ore veins: copper and a new coal seam form clusters that replace only stone, with coal more common and shallower than copper. Mining coal gives coal, which burns as fuel and makes torches. New block and item IDs are appended, and existing IDs are unchanged. | Pass. The coal seam is block 17 and coal is item 269. Veins start in 8-block regions by depth and walk up to 15 steps, and each chunk stamps every vein within reach. Over 12 × 12 chunks at seed 0, chunks held about 74 coal and 39 copper, against 56 copper in v1. Coal burns for two items, like charcoal, and a handle and a coal make four torches. In the preview, a coal seam on a cave wall rendered with its texture. |
| Saves move to format version 8 with the terrain version recorded per world. Version 1–7 worlds open as terrain v1 and keep their edits, furnaces and drops. | Pass. Version 7 saves reject coal and coal seams and any terrain version but 1, and unknown terrain versions report an incompatible world. The existing upgrade tests now expect version 8. In the preview, a new world saved as format 8 with terrain v2, and two placed torches came back as sparse edits after save and reload. |
| Chunk work stays bounded: generation and meshing time per frame and the heap are measured at radius 4 and 8 against the 5H figures. Gloamers appear in dark caves under the existing spawn rules. | Pass, with a higher cost. See below. In the preview at noon in a tunnel at height 12, sky light read 0 and two gloamers spawned within a minute. |
| README, roadmap and changelog describe the milestone. Tests, type checking, and production and desktop builds pass. | Pass. 143 tests, both type checks, the Vite build and the Electron main and preload compile pass. |

### Performance with caves

The CPU benchmark from 5A was rebuilt in Node.js 26 with seed 6138: 36 chunk centers out and back through negative coordinates, 24 frames per center, one generation and two mesh builds per frame, with no WebGL. Both terrain versions ran in the same harness.

| Radius | Terrain | Frames with chunk work | CPU median / p95 / max | Peak chunks | Peak mesh data |
| --- | --- | ---: | ---: | ---: | ---: |
| 4 | v1 | 1,689 | 3.56 / 5.68 / 32.02 ms | 98 | 11.04 MB |
| 4 | v2 | 1,689 | 5.51 / 8.21 / 44.50 ms | 98 | 20.94 MB |
| 8 | v1 | 1,728 | 3.53 / 5.08 / 29.83 ms | 313 | 23.22 MB |
| 8 | v2 | 1,728 | 5.53 / 7.84 / 44.14 ms | 313 | 48.63 MB |

Generating a v2 chunk takes about 1.0–1.7 ms warm against 0.2 ms for v1, and cave walls roughly double the mesh data, because faces underground are drawn without occlusion culling. In the Edge-based preview, a seed 0 world held 60 FPS at radius 4 and 8, with 17.0–18.1 ms slowest frames in short samples. At radius 8 all 289 chunks loaded within about ten seconds, and the JavaScript heap read 41.7 MB, against 31–39 MB at radius 8 in 5H.

### Verification notes

The preview checks moved the player by editing the world in browser storage, and pointed the view by dragging, since tapped arrow keys did not turn it. The browser tool cannot hold a mouse button, so coal was not mined in play. Its drop, fuel and recipe are covered by tests. Another preview server and a Survival world already in browser storage belonged to a separate session and were left alone. The shared settings were returned to radius 4 with F3 off.

Not verified: the packaged desktop game and the launcher with terrain v2, opening a 0.2.0 world in play, mining coal and burning it in play, and fighting a gloamer in a cave. Mesh data and draw counts underground are the main cost of caves. Culling enclosed cave faces is a candidate for later work.

### Milestone 6B · Gloamer pathfinding and reward

Implemented on `feature/gloamer-pathfinding`, started from the 6A commit `cb0f661`, which is open for review as pull request #1. Before work began, the 143 tests, both type checks and the production build passed.

| Acceptance criterion | Result |
| --- | --- |
| A gloamer that sees the player finds a walkable route to them through tunnels and around walls: it steps up one block, drops at most three, needs room for its body, and never routes through unloaded terrain. When the player cannot be reached, it goes to the nearest reachable point instead of walking into a wall. | Pass. `src/pathfinding.js` runs A* over cells a body can stand in, with side, diagonal, step-up and drop moves. Tests check a route around a 19-block wall, a step up and a refused two-block wall, a three-block drop and a refused four-block drop, a refused one-block-high hole, a route that stops at the edge of loaded chunks, and a route along a seed 0 v2 tunnel. In headless chases, a gloamer reached the player behind a wall in 6.9 s and out of a three-sided pocket in 8.7 s, where the straight chase of 0.2.0 never did. A gloamer facing an unreachable player waits at the foot of the wall, and forgets its route when the chase ends. |
| Route searches are DOM-free, bounded in cells per search and searches per frame, re-planned on a timer or when the player moves, and released with the creature. Gloamer chases cost no more than a measured share of the frame. | Pass. A search expands at most 600 cells within 24 blocks, plans at most one route per creature update, and plans again every 0.5 s or when the player moves 1.5 blocks. Routes end next to the player, since a strike only needs reach. See below for cost. |
| Defeating a gloamer gives a reward: gloam shards, which craft into a gloam lantern, a placeable block that gives full light. New block and item IDs are appended, and existing IDs are unchanged. | Pass. The gloam lantern is block 18 and the gloam shard item 270. A gloamer drops one or two shards. Two shards and a glass make a lantern at a workbench, and a test checks that it lights a sealed room at level 15. |
| Saves move to format version 9 for the lantern and shards. Version 1–8 worlds open unchanged. | Pass. Version 8 saves reject shards and lanterns, and keep their terrain version. In the preview, the format 8 world from 6A opened in the new build and was written back as format 9 with terrain v2 and its edits. |
| A gloamer in a v2 cave reaches the player around a corner and over a step in the preview, and defeating it drops shards. | Partly verified. In this session the browser pane delivered about one frame a second in a world, while script tasks stayed under 60 ms, so a live chase could not be judged there. The same cave chase was run headless in the game's own creature code on seed 0 terrain v2, where a gloamer took a 28-cell route down and around rock and struck the player in 4.3 s. The shard drop is covered by tests. A live play-test is still owed. |
| README, roadmap and changelog describe the milestone. Tests, type checking, and production and desktop builds pass. | Pass. 157 tests, both type checks, the Vite build and the Electron main and preload compile pass. |

### Chase cost

Measured in Node.js 26 on seed 0 terrain v2, in the same harness for every row.

| Measurement | Result |
| --- | --- |
| One route search between random cave cells up to 16 blocks apart, 1,500 searches | 0.84 ms median, 1.56 ms p95, 5.56 ms max |
| A creature update with four gloamers chasing along a winding cave, 3,600 updates | 0.044 ms median, 0.27 ms p95, 4.6 ms max, against 0.075 / 0.15 / 2.2 ms with route planning off |
| Time to first strike over 120 reachable cave pairs 6–15 blocks apart | All 120 reached, 3.6 s median, against 119 reached and 3.5 s with route planning off |

A first version read cells through `World.get` and cost 4.9 ms median and 8.5 ms p95 per search, so searches now read chunk arrays directly and remember each cell's footing. Gloamers also steer toward the farthest route cell they can walk to in a straight line, which brought chase times in open caves level with the straight chase. One route search per update keeps the worst frame near 5 ms with several gloamers hunting.

### Verification notes

Routes cover cell centers, so a gloamer will not stand on the edge of a block the way collision allows. In one cave a straight chaser struck from such a perch below the player, while a routed gloamer walked the long way round. The preview server and the Survival world already in browser storage belong to another session and were left alone. The shared settings were returned to F3 off.
