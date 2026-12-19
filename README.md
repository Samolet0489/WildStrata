# WildStrata

**Explore. Shape. Create.**

WildStrata is an independent first-person voxel sandbox for Windows. Explore seed-generated plains, forests, mountains, deserts, and coastlines, and the caves beneath them. In Survival, mine the land for materials and the caves for coal and copper, craft a workbench, picks and a furnace, hunt and cook food among the mossbacks and pebblefowl, light the dark with torches and gloam lanterns, put on copper armor against the gloamers that stalk the night and the caves, and stay clear of long falls and deep water. In Creative, build or excavate with an unlimited supply of materials. Worlds, player progress, and settings are saved locally.

![The view from a rocky ridge over a forest and coastline in WildStrata](docs/screenshots/ridge.png)

[See the main menu](docs/screenshots/menu.png)

## Play on Windows

Open `WildStrata-Setup-0.2.0.msi` to install, or run `WildStrata-Portable-0.2.0.exe` directly. You can also run `WildStrata.exe` from the entire unpacked build directory. The desktop game bundles Electron and all runtime assets. It runs offline, independently of Node.js, a browser, and a local server.

These builds are unsigned. Windows may show a SmartScreen or unsigned publisher warning, and managed Windows devices may block them. Windows 11 Smart App Control blocks them outright, with no option to run them anyway. On such a PC, use the launcher below. The portable executable extracts its files before opening the game.

### Play with the launcher

The launcher plays WildStrata in its own window without an unsigned executable, so it works with Smart App Control on. It runs the built game with Node.js and opens it in a Microsoft Edge app window, which has no tabs or address bar. Chrome is used if Edge is missing. It needs Node.js and this repository, so it suits the development PC rather than sharing the game.

```powershell
pnpm install:shortcut
```

This builds the game and adds a **WildStrata** shortcut to the desktop and Start menu. Open the shortcut to play. Run `pnpm build` again after changing the game, and `pnpm remove:shortcut` to remove the shortcuts. `pnpm launch` builds and starts the launcher in the terminal, with its log.

The launcher saves worlds and settings in `%APPDATA%\WildStrata`, the same folder the Electron build uses, so worlds made in either one appear in both. Do not run both at once. The game is served only to `127.0.0.1`, and only the window the launcher opened can read or change worlds. A second window shows that WildStrata is already open. The launcher stops when the game window closes. Closing the window while a world is open asks for confirmation first, because it cannot wait for a save. Use **Quit Game** or **Save and Quit** to save before closing. The log is `%APPDATA%\WildStrata\launcher.log`.

Choose **Create World**, enter a name, and leave the seed blank for a random world. The seed accepts a signed 32-bit integer. Choose **Survival** (the default) or **Creative**. A world keeps its game mode. New worlds default to a 20-minute day. **Play** opens the world list, with the most recently played worlds first. **Rename** preserves the world's seed and progress. **Delete** requires confirmation and moves desktop world data to a separate local directory.

| Control | Action |
| --- | --- |
| W, A, S, D | Move |
| Mouse or arrow keys | Look |
| Space | Jump or swim upward |
| Ctrl, or double-tap W | Sprint or swim faster. A double tap sprints until W is released. |
| Shift | Crouch: walk slowly with a lower view, and stay on ledges |
| Left click | Remove the targeted block, or strike the targeted creature. Hold in Survival. |
| Right click | Place at the targeted face. In Survival, eat held food, put on held armor, or use a targeted workbench or furnace. Crouch to place a block against a workbench or furnace instead. |
| Middle click or R | Pick the targeted material |
| 1–9 or wheel | Select a hotbar slot |
| E or I | Open or close the inventory |
| Q, or Ctrl+Q | Drop one of the held item, or the whole stack, in Survival |
| Esc | Pause and release the pointer |
| F3 | Toggle diagnostics |
| F11 | Toggle desktop fullscreen |

**Toggle sprint** in **Settings** makes Ctrl switch sprinting on and off instead of holding it. In a browser and in the Edge launcher window, Ctrl+W closes the page, which the game cannot prevent, so sprint forward with a double tap of W there. The desktop app ignores Ctrl+W. If a host declines pointer capture, drag the view or use the arrow keys. In Survival drag mode, hold the pointer still to mine and drag to look. Resuming after a focus change requires a click. Bedrock protects the foundation, and water remains where it generates unless displaced by a placed block. Copper and leaves can be sampled into the hotbar.

## Survival and Creative

Survival players start with an empty 36-slot inventory: a nine-slot hotbar and a 27-slot backpack. Stacks hold up to 64 blocks, and placing a block uses one. Hold the remove control to mine. A crack overlay shows progress, and each material has its own breaking time. Bedrock cannot be broken. Broken blocks go straight into the inventory, hotbar first. Grass yields dirt, stone yields cobblestone, glass yields nothing, and leaves yield a leaf block one time in four and wild berries about one time in eight. If the inventory is full, the drop falls to the ground instead and a notice appears.

### Dropped items

Press Q to throw one of the held item ahead, or Ctrl+Q to throw the whole stack. Dropped items fall, rest on the ground as small spinning blocks or icons, and float up in water. Walk over an item to pick it up: one you threw can be picked up after a second and a half, and one that spilled after half a second. Matching items lying together combine. An item disappears after five minutes on loaded terrain, and an item in an unloaded chunk waits there unchanged. A world keeps up to 512 dropped items, and the oldest goes first. Creative players cannot drop items.

Stone, cobblestone, bricks, coal seams and copper need a pick. By hand they take five times longer and drop nothing. Any pick collects stone, cobblestone, bricks and coal. Copper needs a stone or copper pick. The pick in the selected hotbar slot speeds up these blocks: a timber pick halves their time, a stone pick cuts it to a third, and a copper pick to under a quarter. Each of these blocks uses up one of the pick's uses: 48 for timber, 120 for stone and 260 for copper. A bar under the slot shows what is left, and the pick disappears when it wears out. Other blocks break at the same speed with or without a pick and do not wear it.

### Crafting

The inventory screen lists every recipe, what it uses, and whether it is ready. Select a recipe to make it once. Ingredients come from the backpack before the hotbar, and nothing changes if the result has no room.

| Recipe | Uses | Where |
| --- | --- | --- |
| 4 oak planks | 1 oak log | Anywhere |
| 4 handles | 2 oak planks | Anywhere |
| Workbench | 4 oak planks | Anywhere |
| Timber pick | 3 oak planks and 2 handles | Workbench |
| Stone pick | 3 cobblestone and 2 handles | Workbench |
| Copper pick | 3 copper and 2 handles | Workbench |
| Furnace | 8 cobblestone | Workbench |
| Torch × 4 | 1 handle and 1 charcoal | Anywhere |
| Torch × 4 | 1 handle and 1 coal | Anywhere |
| Copper helm | 3 copper | Workbench |
| Copper mail | 5 copper | Workbench |
| Copper boots | 2 copper | Workbench |
| Gloam lantern | 2 gloam shards and 1 glass | Workbench |

Place a workbench, then use it with the place control to open the workbench screen, where pick recipes are available. A new Survival player can punch logs, make planks, handles and a workbench, then a timber pick, and work up to stone and copper.

### Furnace

Place a furnace and use it with the place control. The furnace screen has a slot for something to cook or smelt, a fuel slot beneath it, and a result slot. Select an inventory stack, then a furnace slot, to put it in. Select a furnace slot, then an inventory slot, to take it out. Selecting the result collects it wherever it fits. The flame shows the fuel left in the burning item, and the arrow shows progress.

Each item takes 8 seconds. A log or workbench burns for three items, coal or charcoal for two, a plank for one, and a handle for a quarter of one. A furnace lights a new fuel item only when it has something to cook and room for the result, and progress cools back while it has no fuel. Furnaces keep working while the world is open, even far away and with their screen closed. They pause with the game. Breaking a furnace needs a pick, and its contents go back into the inventory. What does not fit falls to the ground.

| Put in | Comes out |
| --- | --- |
| Raw haunch | Roast haunch |
| Raw fowl | Roast fowl |
| Sand | Glass |
| Cobblestone | Stone |
| Dirt | Bricks |
| Oak log | Charcoal |

### Light and torches

Every block face is lit by the cell in front of it. Sky light is full in open air under the sky and fades by one level for each block it spreads into covered space, so tunnels and overhangs grow dark within a few blocks of their mouth. Night dims sky light. Torches give light of their own, level 14, which fades by one level a block, passes through air, water, glass and leaves, and is stopped by solid blocks. Torchlight is warm and does not change with the time of day. Creatures and dropped items take the light of the cell they stand in.

A torch stands on top of a solid, opaque block and breaks at once. If the block under it is removed, the torch drops. A gloam lantern, crafted from the shards gloamers drop, is a full block that gives the brightest light, level 15, and can be placed anywhere a block can. Press F3 to see the sky and block light where you stand.

### Caves and ore

New worlds use terrain v2. Below the same surface as before, winding tunnels at least three blocks tall run from just above the bedrock floor to a few blocks under the ground, and larger caverns open mostly between heights 14 and 44. Caves keep a solid floor over bedrock, never open into the sea, and reach the surface through occasional dry entrances on hills and mountains, where trees never stand over the opening. Caves are dark away from their entrances, so gloamers appear there by day as well as at night.

Ore forms in veins that replace stone at least four blocks under the surface. Coal seams are common from height 10 up into the hills, and mining one with any pick gives coal, which burns like charcoal and makes torches. Copper is rarer and lies deeper, mostly below height 50. Caves cut through veins, so look for ore on cave walls.

Worlds created before terrain v2, including every world from WildStrata 0.2.0, keep generating exactly the terrain they had: no caves, and copper in small clusters under the surface. F3 shows a world's terrain version.

### Armor

Copper armor has three pieces: a helm worth 2 points, mail worth 4 and boots worth 1. Put a piece on by right-clicking with it held, or by selecting it and then its slot in the armor row under the hotbar in the inventory. Select a worn piece, then an inventory slot, to take it off. Armor points show above the hearts. Each point removes 8% of the damage a creature deals, so a full set removes 56%, rounded to whole half hearts with at least a half heart taken. Each hit wears every worn piece by one: a helm lasts 90 hits, mail 130 and boots 80. Armor does not reduce damage from falls, drowning or hunger.

Health is shown as ten hearts. A fall of more than three blocks costs one half heart for each further block, and landing in water is safe. Below the surface, the air meter lasts 10 seconds, then drowning costs one heart each second. When health runs out, the player returns to the world spawn with the inventory intact and a full food meter.

### Food and hunger

The food meter under the hearts has ten icons. It runs down slowly even at rest, about one half icon every 75 seconds, and faster while walking, sprinting, jumping, mining, striking creatures and healing. Health returns at one half heart every four seconds while the player has air and the meter is at nine icons or more, and each half heart healed costs food. Sprinting stops at three icons or fewer. An empty meter costs one half heart every four seconds, down to half a heart, but never knocks the player out.

Select a food in the hotbar and use the place control to eat it. Food is eaten only when the meter is not full.

| Food | Restores | Source |
| --- | --- | --- |
| Wild berries | 1 icon | Leaves, about one time in eight |
| Raw fowl | 1½ icons | Pebblefowl |
| Raw haunch | 2 icons | Mossbacks, one or two each |
| Roast fowl | 3 icons | Raw fowl in a furnace |
| Roast haunch | 4 icons | Raw haunch in a furnace |

### Creatures

Two original, passive creatures live on the surface. Mossbacks are stocky, shaggy grazers with moss growing on their backs, found on grassland and in forests. Pebblefowl are small, speckled ground birds that blend in with gravel, found on plains, mountains and sand. Up to ten creatures spawn on loaded terrain 18–44 blocks from the player. They wander, step up single blocks, turn back at drops deeper than three blocks, and float in water. They are released when their chunk unloads, when they are more than 80 blocks away, or when the world closes, and they are not saved.

The gloamer is an original hostile creature: a gaunt, long-armed shade with pale, glowing eyes. Gloamers appear only in Survival, 16–40 blocks from the player, where block light is 3 or less and sky light, dimmed by the time of day, is 4 or less. That means on open ground at night and in dark tunnels at any time, but never close to torches. Up to four roam at once, with a new attempt every three seconds. A gloamer that sees the player within 16 blocks chases at 2.6 blocks a second, slower than walking, and strikes for 1.5 hearts once a second. Gloamers find their way to the player: they follow tunnels and go around walls, climb one-block steps and drop down ledges of up to three blocks, and they never route through unloaded terrain. When the player cannot be reached, a gloamer waits at the closest point it can reach. Gloamers have 12 health, are knocked back but never flee, and drop one or two gloam shards. In daylight under open sky they shrink and fade away within a second. When the player is knocked out, every gloamer loses the trail and is released.

The remove control strikes the creature under the crosshair when it is nearer than any block, once every 0.45 seconds while held. A hand or a held item deals 2 damage, and timber, stone and copper picks deal 3, 4 and 5, each strike using one of the pick's uses. A mossback takes 8 damage and a pebblefowl 4. Struck creatures flash red, are knocked back and flee. A defeated creature's meat goes straight into the inventory. In Creative, creatures can be struck but drop nothing.

In the inventory, select a stack, then select another slot to move it, swap the two, or combine matching stacks. Creative players have unlimited blocks, break blocks instantly, and take no damage. They do not craft, use picks, or get hungry. The Creative inventory lists every placeable material, including the workbench. Select a hotbar slot, then choose a material for it.

If graphics are interrupted, play pauses while WildStrata waits for the graphics context to return. You can resume once nearby meshes have been rebuilt, or save from the pause menu. If a saved position intersects solid terrain, WildStrata moves the player up to the first clear position and preserves the blocks.

## Saves and settings

Electron resolves the data directory with `app.getPath('userData')`, typically `%APPDATA%\WildStrata` on Windows. The installer and portable executable use the same default location.

| Path inside user data | Contents |
| --- | --- |
| `settings.json` | Graphics, controls, audio, fullscreen and autosave interval |
| `worlds/<uuid>/world.json` | World metadata, game mode, terrain version and configuration, clock, player position, inventory and tool wear, health, air and food, sparse edits, the contents and progress of each furnace, and dropped items |
| `worlds/<uuid>/world.bak.json` | Previous complete, validated snapshot |
| `deleted-worlds/` | Worlds removed from the in-game list |

Autosave defaults to 60 seconds and can be changed in **Settings**. Use **Save World**, **Save and Quit to Main Menu**, or **Quit Game** from pause. Closing the desktop window also requests a save before exit. A failed write leaves the game open with the in-memory changes available for a retry. If the primary snapshot is damaged and its backup validates, the game opens the backup and displays a recovery notice. Saves use format version 9, which adds gloam shards and gloam lanterns. Version 8 worlds open unchanged, with their terrain version. Version 1–7 worlds keep terrain v1. Version 6 worlds open with no armor, version 5 worlds with no dropped items, version 4 worlds with no furnaces, version 3 worlds with a full food meter, and version 2 and 7 worlds unchanged. Version 1 worlds from WildStrata 0.1.0 open as Creative worlds with their hotbar materials and edits. All are written as version 9 on the next save, so older versions of the game cannot open them afterwards. Saves from unsupported versions display an incompatibility error.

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

`pnpm dev:desktop` builds the renderer and compiles the Electron main and preload scripts before launching. `pnpm dist:win` targets an NSIS setup executable and a portable executable. `pnpm dist:win:msi` builds a Windows Installer package and the portable executable. Both commands write unsigned x64 builds under `release/`. The developer machine needs internet access for the first dependency and packaging tool downloads. For a future release, change the version in `package.json`, which Vite passes to the menu and the F3 overlay as `__APP_VERSION__` and Electron Builder uses for the installer names, add a changelog section, then run the verification commands and package again. The CI workflow tests and packages on Windows without publishing.

Use the alternate configuration to compile locally if Windows policy prevents WiX from running ICE validation.

```sh
pnpm build:desktop
pnpm exec electron-builder --win msi portable --x64 --publish never --config electron-builder-no-ice.yml
```

## Architecture

- The existing TypeScript-checked JavaScript engine uses a custom WebGL renderer. Terrain, player physics, picking, and CPU meshing run without the DOM. Vite builds the HTML/CSS client, Vitest runs the engine and storage tests, and Electron Builder packages the desktop application.
- Terrain v1 combines seeded noise for landforms and biomes with absolute-coordinate tree roots. Terrain v2, in `src/terrain.js` beside v1, keeps that surface and adds caves and ore veins. Cave fields are 3D value noise sampled on a lattice every four blocks at absolute coordinates and interpolated per column, so every chunk agrees at its seams. Ore veins start in 8 × 8 × 8 regions and walk from a hashed start, and each chunk stamps every vein that can reach it, so results do not depend on load order. A world's terrain version is saved with it and never changes. Chunks contain 16 × 128 × 16 voxels and are generated nearest first. The engine defaults to one generation and two mesh updates per frame. Collision keeps unavailable terrain closed.
- GPU buffers stay in the renderer and are released on eviction or when leaving a world. Face neighbors are invalidated on seam edits, arrival, and eviction. The client owns keyboard and pointer handling and disposes of session listeners and the animation loop on return to the menu.
- The sandboxed renderer can access only the preload's world, settings, and window operations. The Electron main process validates both IPC origin and data. Packaged assets load from a private application protocol with a restrictive content policy. The main process serializes file operations, flushes each temporary snapshot, and atomically replaces the primary file.
- Inventory, mining progress, drops, health and air live in DOM-free modules (`src/inventory.js` and `src/survival.js`) and advance with the 120 Hz physics step. Items that are not blocks, such as picks and handles, are defined in `src/items.js` with IDs from 256, so they never collide with block IDs. Recipes are data in `src/recipes.js`. The client only maps input and draws the HUD. The renderer draws the crack overlay from atlas tiles on the targeted block.
- Creatures live in `src/creatures.js`, which spawns, moves and releases them with the same collision as the player, so they never enter unloaded terrain. They step at a fixed 60 Hz. `src/creature-models.js` turns them into camera-relative box triangles on the CPU each frame, and the renderer draws these from one dynamic buffer after the terrain. Hunger and eating live in `src/survival.js` beside health and air. Furnaces live in `src/furnace.js`, keyed by block position apart from the chunks, and are saved only while a sparse edit still places a furnace at their position. Dropped items live in `src/drops.js`, which moves them with the player's collision code in fixed 60 Hz steps, and `src/item-models.js` builds their triangles for the creature buffer. Crouching and its ledge guard are part of the player physics in `src/player.js`.
- Gloamer routes come from `src/pathfinding.js`, a DOM-free A* search over cells a body can stand in, reading chunk data directly. Each search covers at most 600 cells within 24 blocks of the gloamer and stops next to the player. `Fauna` plans at most one route per update, plans again every half second or when the player moves 1.5 blocks, and drops a route when the chase ends. Between plans a gloamer steers toward the farthest of the next few route cells it can walk to in a straight line.
- Light lives in `src/lighting.js`. When a chunk is meshed, sky and block light are flood-filled over the chunk and its eight neighbors in reused typed arrays, and each face is packed with the light of the cell it faces in the existing vertex value, so the vertex layout is unchanged. The chunk keeps its own light for creatures and items, and releases it when it unloads. A block change that alters light marks the chunk and its eight neighbors for remeshing, within the per-frame mesh budget. The shader scales sky light by the time of day and adds warm block light.
- The clock changes sky, fog and voxel face lighting without dynamic shadows. Footsteps, building, water and interface sounds are synthesized locally with Web Audio.

## Verification

See the [roadmap](ROADMAP.md) for acceptance results and the [Milestone 5A regression report](BUG_REPORT.md) for reproduction steps, performance measurements, and verification limits. To repeat the gameplay check, use seed 6138. The beach is west of the spawn, the near ridge is east, forest is north near X −4, Z −64, and desert is north near X 0, Z −124.

1. Enter a new world and use F3 to watch the initial generation and mesh queues drain. Walk, sprint, jump, and exit water with Space. Try both mouse edits and the Q/E/R bindings.
2. In a Survival world, hold the left mouse button on grass and stone and check the crack overlay, the dirt and cobblestone drops, and the stack counts. Place blocks until a stack empties. Open the inventory with I and move, swap and combine stacks. Swim into deep water west of the spawn, let the air run out, and check the death screen, the respawn and the kept inventory. Create a Creative world and check instant breaking, unlimited placing and the material palette.
3. In a Survival world, cut a tree, then craft planks, handles and a workbench. Place and use the workbench, craft a timber pick, and check that stone now drops cobblestone faster and the wear bar shrinks. Make a stone pick and mine copper. Check that stone mined by hand drops nothing.
4. In a Survival world, press F3 and watch the creature count rise to ten, and the nearest creature's position. Walk to a mossback and strike it with a pick: check the red flash, the knock-back, the flight, the wear, and the raw haunch. Sprint and jump until the food meter drops, then eat. Mine leaves until wild berries appear. Craft and place a furnace, smelt dirt with a log, close the screen, and check the bricks keep coming. Save and reload mid-burn, then break the furnace with a pick and check its contents return. Open a Creative world and check that the vitals are hidden and creatures still spawn.
5. In a Survival world, compare walking, holding Ctrl, a double tap of W, and holding Shift over open ground. Crouch toward a drop and check you stop at the edge. Press E twice to open and close the inventory. Drop one item with Q and a stack with Ctrl+Q, back away, walk over them, and save and reload with an item on the ground.
6. In a Survival world at night, press F3 and watch gloamers spawn and the sky light value. Craft torches from charcoal, place one, and check the warm light and the block light value. Put on copper armor, let a gloamer strike, and check the armor meter, the smaller damage and the wear. Strike a gloamer until it is defeated, pick up its gloam shards, and wait for dawn to see the rest fade. Craft a gloam lantern at a workbench and place it in a dark room.
7. Create a world with seed 0 and walk to the cave entrance near X −12, Z 14, or the chasm near X −40, Z −40. Follow a tunnel underground, place a torch, find a coal seam on a wall and mine it with a pick, then burn the coal or make torches from it. Open a world saved by 0.2.0 and check that F3 shows terrain v1 and no caves appear. In a tunnel, step behind a wall or onto a ledge and check that a gloamer comes around or up to reach you.
8. Place and remove blocks around a chunk seam. Travel beyond the unload radius, return, and verify the edits. Save, close, and reload to check the terrain, time, player position and hotbar.
9. Create a second world with a different seed. Return to the first and verify their edits stay separate. Change a setting, restart, and check that it persists.
10. Verify Escape, focus loss, resume, window resizing, fullscreen, and save-before-close. Check that confirming deletion moves the selected world's files and canceling leaves it available.

Known limits include chunk-level transparency sorting where glass and water overlap, small dark triangles that can appear on some sand surfaces, a cap of one million sparse edits per world and 64 MiB per save file, and one retained previous save per world. The browser preview uses browser storage and its quota. Performance depends on GPU, display refresh, draw distance and resolution scaling.

## Contributing

Keep procedural generation deterministic, preserve block IDs and save compatibility, and include the verification results with changes to terrain, rendering or persistence. Report reproducible issues with the version, seed, coordinates, and relevant F3 diagnostics. Review [AGENTS.md](AGENTS.md), the [roadmap](ROADMAP.md), and the [changelog](CHANGELOG.md). [WildStrata repository](https://github.com/Samolet0489/WildStrata)

The block textures, branding, terrain imagery and synthesized sound effects were created for WildStrata. [Asset notes](assets/ATTRIBUTION.md)
