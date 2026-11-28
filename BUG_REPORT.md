# Milestone 5A regression report

The baseline is the Windows x64 Iteration 4 build at commit `2b6aa9d`. Testing used isolated desktop and Edge profiles. The desktop baseline opened with no development server, loaded only bundled assets, and passed the 36 existing tests, type checking, and the desktop build. The filesystem junction test required host permission to create a temporary junction. The packaged regression also passed with renderer offline emulation enabled.

Severity follows the iteration brief. Critical covers crashes, data loss, corrupted saves, or completely broken gameplay. High covers major gameplay, performance, or reliability failures. Medium covers noticeable issues that have a workaround. Low covers minor visual or usability issues.

## Reported issues

| ID | Severity | Reproduction | Expected behavior | Baseline behavior and root cause | Resolution and regression coverage |
| --- | --- | --- | --- | --- | --- |
| WS-501 | High | Enter a world, trigger loss of its WebGL context with `WEBGL_lose_context`, then request restoration. | Gameplay pauses, and after the context returns a player can resume the same world. | The world remained paused and could only be saved and exited. The context-loss event did not opt in to restoration. The session had no path to rebuild the renderer. | Fixed. Retire invalid GPU resources, rebuild the renderer after restoration, and remesh the existing world within the per-frame budget. The desktop regression forces loss and recovery on the same canvas. |
| WS-502 | High | Block writes to `settings.json` using a directory at that location, change or save settings, then quit. | The settings error is shown. Quit succeeds once the world save succeeds. | The quit request was refused even from the home screen. The rejected settings promise was awaited again on every close. | Fixed. Close waits for outstanding settings writes and proceeds independently if a settings write failed. World-save failures still leave the session open for retry. Covered by desktop failure injection. |
| WS-503 | High | Hold a movement key on flat ground at about 15 rendered frames per second and compare with the distance at 60 FPS. | Walking speed remains approximately 4.1 blocks per second at both cadences. | The 50 ms limit discarded about 17 ms of physics time per 67 ms frame. A steady 15 FPS therefore simulated about 75% of elapsed time. | Fixed. The 120 Hz simulation now catches up across up to 100 ms per frame. The limit bounds work during larger stalls and keeps individual collision steps short. The browser regression measures both frame cadences. |
| WS-504 | High | Open a valid v1 snapshot whose saved feet intersect solid blocks, including glass placed across an edited seam. | The player moves to a clear position, and the original edits remain intact. | The snapshot passed schema validation, but each collision step started inside solid terrain. A player surrounded by several blocks could stay trapped. | Fixed. Wait for nearby terrain, then move an obstructed pose upward to the first clear height. An out-of-bounds runtime pose returns to the deterministic world spawn. Unit tests cover unloaded neighbors, pose recovery, preserved blocks, and reset of vertical movement. |
| WS-505 | Medium | Change slots, sample a block, or move the camera, then lose focus before the next simulation frame. | Autosave can see the latest input changes after pausing. | These changes relied on a later active render frame marking the session dirty. If a previously acknowledged snapshot left the queue clean, focus loss before that frame could defer those changes until gameplay or a forced save. | Fixed. Input paths mark the save revision when they change the view or hotbar. The existing save queue test covers revisions changed during a write. Desktop restart and browser pause/save checks cover the input state through normal UI paths. |
| WS-506 | Medium | Inspect overlapping glass and water from angles where surfaces in the same or adjacent chunks overlap. | Translucent surfaces composite consistently as the view changes. | The release sorts transparency by chunk, so some surfaces can blend in the wrong order. This is a known Iteration 4 limitation. | Open. A separate rendering change would be needed. Automated tests verify transparent face culling and ray targeting. Per-surface blend order was not graded in the 5A runtime checks. |

## Regression matrix

| Area | Evidence |
| --- | --- |
| Desktop startup and shutdown | The Iteration 4 unpacked package reached home, entered a world, saved, shut down, and reopened in the same test profile. The rebuilt package passed duplicate-instance prevention, native resize, minimize and restore, and native close after a settings write error. The runs checked fullscreen and windowed modes, native pointer lock, pause, and clean keyboard input after an injected blur with a movement key held. No WildStrata or Electron test processes remained after the runs. |
| Movement and collision | Existing unit tests cover walking, sprinting, jumping and landing, diagonal normalization, gravity after removing the supporting block, unloaded seams, swimming and rising above the waterline. New tests cover jumping into a low ceiling and an inside corner, plus out-of-bounds and obstructed-pose recovery. The packaged and preview runs exercised movement and signed chunk seams. |
| Block interaction | Unit tests cover five-block reach, selected faces, near-foot placement rejection, vertical rays, glass, water, signed seams, immediate collision changes, and face-neighbor invalidation. Desktop runs saved both removed terrain and placed bricks. The production preview checked slot selection, keyboard look and edits, pause, and browser storage. |
| Terrain and streaming | Full chunks match across generation orders for the same seed. Tests cover different seeds, biome and water characteristics, connected canopies at seams, job budgets, deduplication, discarded requests, retained edits, bounded eviction, and GPU buffer disposal. Spawn coverage includes zero, negative seeds, and both signed 32-bit endpoints. The benchmark travelled 36 chunk centers out and back through negative coordinates at radii 2, 4, and 8. |
| Persistence | Both packaged builds passed the full scenario with two independent worlds, edit and pose restoration, hotbar, world clock, autosave, save failure and retry, canceling and confirming deletion, and settings after restart. Tracked GPU buffers and programs returned to zero on both world exits. The rebuilt package also opened a copied Iteration 4 save with sparse edits and the previously selected slot. Unit tests cover rename, switching storage instances, backup recovery, interrupted temporary writes, rejection of future versions, and preservation of the previous valid snapshot. |

## Performance

Baseline desktop at seed 6138, radius 4, on the Radeon 680M with ANGLE/D3D11 reached home in 445–614 ms over two packaged launches. At spawn, a settled sample was 60 FPS with 16.7 ms mean and 17.0 ms maximum. The renderer reported about 21.2 MB of JavaScript heap on that sample. The Edge preview had a cold sample of 46 FPS and a 116.8 ms maximum while mesh work was still queued, then 60 FPS at the seam with a 16.9 ms maximum. The rebuilt preview sampled 60 FPS at spawn and after a signed seam crossing, with 16.8 and 17.3 ms maxima respectively. These are short samples at display refresh.

The rebuilt desktop package reached home in 565–666 ms on subsequent launches. In the full run, it sampled 60 FPS at spawn and after crossing into chunk −1/0, with 16.9 and 17.3 ms maxima respectively. The renderer reported about 14.9 MB of JavaScript heap at spawn. During the short route it stabilized at 99 loaded chunks with both queues empty. Heap snapshots vary with garbage collection and are a point-in-time measurement.

On a flat platform in the rebuilt preview, a two-second walk covered 8.27 blocks at 60 FPS and 8.20 blocks at a throttled 15 FPS. Radius was 2, the nearby queues were drained, and both runs used fallback input. The 15 FPS sample averaged 66.8 ms between frames.

The CPU run used Node.js 24, seed 6138, 24 frames per center, one generation and two mesh builds per frame, and a stub for WebGL buffer uploads. It used a single placed edit at the origin and verified that it survived eviction and return. Queues drained on return, and submitted buffers were released at teardown.

| Radius | Frames with chunk work | CPU median / p95 / max | Peak chunks | Peak buffer handles / submitted data |
| --- | ---: | ---: | ---: | ---: |
| 2 | 1,090 | 3.50 / 8.75 / 28.46 ms | 34 | 53 / 6.41 MB |
| 4 | 1,792 | 3.10 / 5.93 / 23.36 ms | 98 | 145 / 12.42 MB |
| 8 | 2,079 | 2.46 / 4.89 / 18.78 ms | 313 | 454 / 31.07 MB |

The work mix differs by radius and some local build work overlapped the measurements. GPU upload time and driver memory are outside this CPU benchmark. Forty warm desktop-store saves with three sparse edits had a median of 11.09 ms, p95 of 13.67 ms, and maximum of 17.07 ms, including atomic backup and primary writes.

## Verification limits

The offline check emulated offline operation in the renderer and confirmed only bundled resources loaded. A physically disconnected machine and a clean Windows installation without a Node.js installation were outside this run. Window minimization and injected focus loss were checked, while the physical Alt+Tab keystroke and cross-application focus behavior remain open. The rebuilt package was tested unpacked. The installer and portable artifacts from Iteration 4 were reviewed through its release report, and new installer or portable artifacts were outside this checkpoint. Extended browser heap, full process memory, GPU-driver retention, and other GPUs remain unmeasured.

The supplied brief ends during the save compatibility checklist. The regression scope includes the visible 5A criteria and the available Iteration 4 v1 save.
