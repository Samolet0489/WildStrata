# WildStrata

**Explore. Shape. Create.**

WildStrata is an independent first-person voxel sandbox for Windows. Explore seed-generated plains, forests, mountains, deserts, and coastlines, then build or excavate with an unlimited supply of materials. Worlds, player progress, and settings are saved locally.

![The view from a rocky ridge over a forest and coastline in WildStrata](docs/screenshots/ridge.png)

[See the main menu](docs/screenshots/menu.png)

## Play on Windows

Open `WildStrata-Setup-0.1.0.msi` to install, or run `WildStrata-Portable-0.1.0.exe` directly. You can also run `WildStrata.exe` from the entire unpacked build directory. The desktop game bundles Electron and all runtime assets. It runs offline, independently of Node.js, a browser, and a local server.

These builds are unsigned. Windows may show a SmartScreen or unsigned publisher warning, and managed Windows devices may block them. The portable executable extracts its files before opening the game.

Choose **Create World**, enter a name, and leave the seed blank for a random world. The seed accepts a signed 32-bit integer. New worlds default to a 20-minute day. **Play** opens the world list, with the most recently played worlds first. **Rename** preserves the world's seed and progress. **Delete** requires confirmation and moves desktop world data to a separate local directory.

| Control | Action |
| --- | --- |
| W, A, S, D | Move |
| Mouse or arrow keys | Look |
| Space | Jump or swim upward |
| Shift | Sprint or swim faster |
| Left click or Q | Remove the targeted block |
| Right click or E | Place at the targeted face |
| Middle click or R | Pick the targeted material |
| 1–9 or wheel | Select a hotbar slot |
| Esc | Pause and release the pointer |
| F3 | Toggle diagnostics |
| F11 | Toggle desktop fullscreen |

If a host declines pointer capture, drag the view or use the arrow keys. Resuming after a focus change requires a click. Bedrock protects the foundation, and water remains where it generates unless displaced by a placed block. Copper and leaves can be sampled into the hotbar.

If graphics are interrupted, play pauses while WildStrata waits for the graphics context to return. You can resume once nearby meshes have been rebuilt, or save from the pause menu. If a saved position intersects solid terrain, WildStrata moves the player up to the first clear position and preserves the blocks.

## Saves and settings

Electron resolves the data directory with `app.getPath('userData')`, typically `%APPDATA%\WildStrata` on Windows. The installer and portable executable use the same default location.

| Path inside user data | Contents |
| --- | --- |
| `settings.json` | Graphics, controls, audio, fullscreen and autosave interval |
| `worlds/<uuid>/world.json` | World metadata, terrain v1 configuration, clock, player state and sparse edits |
| `worlds/<uuid>/world.bak.json` | Previous complete, validated snapshot |
| `deleted-worlds/` | Worlds removed from the in-game list |

Autosave defaults to 60 seconds and can be changed in **Settings**. Use **Save World**, **Save and Quit to Main Menu**, or **Quit Game** from pause. Closing the desktop window also requests a save before exit. A failed write leaves the game open with the in-memory changes available for a retry. If the primary snapshot is damaged and its backup validates, the game opens the backup and displays a recovery notice. Saves from unsupported versions display an incompatibility error.

To recover a deleted desktop world manually, close the game, then move its directory from `deleted-worlds/` to `worlds/` using the original 36-character UUID as the directory name. Keep separate copies of important worlds before changing save files. The browser preview stores its own worlds in browser storage.

## Development and builds

Install Node.js 22.12+ and the pnpm version pinned in [package.json](package.json).

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm build
pnpm preview
```

Open [the production browser preview](http://127.0.0.1:4173/). Use `pnpm dev` for the Vite development server. The browser preview accepts optional `seed` and `radius` query values to prefill the seed and override the initial render distance.

```sh
pnpm dev:desktop
pnpm dist:win
pnpm dist:win:msi
```

`pnpm dev:desktop` builds the renderer and compiles the Electron main and preload scripts before launching. `pnpm dist:win` targets an NSIS setup executable and a portable executable. `pnpm dist:win:msi` builds a Windows Installer package and the portable executable. Both commands write unsigned x64 builds under `release/`. The developer machine needs internet access for the first dependency and packaging tool downloads. For a future release, update version metadata in `package.json`, the menu, diagnostics, and changelog, then run the verification commands and package again. The CI workflow tests and packages on Windows without publishing.

Use the alternate configuration to compile locally if Windows policy prevents WiX from running ICE validation.

```sh
pnpm build:desktop
pnpm exec electron-builder --win msi portable --x64 --publish never --config electron-builder-no-ice.yml
```

## Architecture

- The existing TypeScript-checked JavaScript engine uses a custom WebGL renderer. Terrain, player physics, picking, and CPU meshing run without the DOM. Vite builds the HTML/CSS client, Vitest runs the engine and storage tests, and Electron Builder packages the desktop application.
- Terrain v1 combines seeded noise for landforms and biomes with absolute-coordinate tree roots. Chunks contain 16 × 128 × 16 voxels and are generated nearest first. The engine defaults to one generation and two mesh updates per frame. Collision keeps unavailable terrain closed.
- GPU buffers stay in the renderer and are released on eviction or when leaving a world. Face neighbors are invalidated on seam edits, arrival, and eviction. The client owns keyboard and pointer handling and disposes of session listeners and the animation loop on return to the menu.
- The sandboxed renderer can access only the preload's world, settings, and window operations. The Electron main process validates both IPC origin and data. Packaged assets load from a private application protocol with a restrictive content policy. The main process serializes file operations, flushes each temporary snapshot, and atomically replaces the primary file.
- The clock changes sky, fog and voxel face lighting without dynamic shadows. Footsteps, building, water and interface sounds are synthesized locally with Web Audio.

## Verification

See the [roadmap](ROADMAP.md) for acceptance results and the [Milestone 5A regression report](BUG_REPORT.md) for reproduction steps, performance measurements, and verification limits. To repeat the gameplay check, use seed 6138. The beach is west of the spawn, the near ridge is east, forest is north near X −4, Z −64, and desert is north near X 0, Z −124.

1. Enter a new world and use F3 to watch the initial generation and mesh queues drain. Walk, sprint, jump, and exit water with Space. Try both mouse edits and the Q/E/R bindings.
2. Place and remove blocks around a chunk seam. Travel beyond the unload radius, return, and verify the edits. Save, close, and reload to check the terrain, time, player position and hotbar.
3. Create a second world with a different seed. Return to the first and verify their edits stay separate. Change a setting, restart, and check that it persists.
4. Verify Escape, focus loss, resume, window resizing, fullscreen, and save-before-close. Check that confirming deletion moves the selected world's files and canceling leaves it available.

Known limits include chunk-level transparency sorting where glass and water overlap, a cap of one million sparse edits per world and 64 MiB per save file, and one retained previous save per world. The browser preview uses browser storage and its quota. Performance depends on GPU, display refresh, draw distance and resolution scaling.

## Contributing

Keep procedural generation deterministic, preserve block IDs and save compatibility, and include the verification results with changes to terrain, rendering or persistence. Report reproducible issues with the version, seed, coordinates, and relevant F3 diagnostics. Review [AGENTS.md](AGENTS.md), the [roadmap](ROADMAP.md), and the [changelog](CHANGELOG.md). [WildStrata repository](https://github.com/Samolet0489/WildStrata)

The block textures, branding, terrain imagery and synthesized sound effects were created for WildStrata. [Asset notes](assets/ATTRIBUTION.md)
