# Changelog

## Unreleased

### Milestone 6B

- Gloamers now find their way to the player through tunnels and around walls. They climb one-block steps, drop down ledges of up to three blocks, never route through unloaded terrain, and wait at the closest point they can reach when the player is out of reach.
- Defeated gloamers drop one or two gloam shards. Two shards and a glass make a gloam lantern at a workbench, a block that gives the brightest light.
- Moved saves to format version 9 for gloam shards and lanterns. Version 1–8 worlds open unchanged and are written as version 9 on their next save.

### Milestone 6A

- Added terrain v2 for new worlds: winding tunnels and caverns below the same surface, with occasional dry entrances on hills and mountains. Caves keep a floor over bedrock and never open into the sea.
- Added ore veins. Coal seams are common and shallow, copper is rarer and deeper, and both show on cave walls. Mining a coal seam with any pick gives coal, which burns as fuel and makes four torches with a handle.
- Moved saves to format version 8, which records each world's terrain version. Version 1–7 worlds, including every 0.2.0 world, keep terrain v1 and generate exactly as before. F3 shows the terrain version.

## 0.2.0

WildStrata 0.2.0 adds Survival play to the 0.1.0 sandbox: mining, crafting, tools, food and hunger, creatures, a furnace, dropped items, light and torches, copper armor and the gloamer. Worlds from 0.1.0 open as Creative worlds and are saved in the new format, which 0.1.0 cannot open.

### Milestone 5H

- Set the version to 0.2.0 in one place, `package.json`. The menu, the F3 overlay and the installer names read it from there.
- Listed charcoal among the fuels on the furnace screen.
- Checked the MSI, portable and unpacked builds and the launcher with a 0.1.0 world, and measured performance with lighting. See the roadmap for the results and limits.

### Milestone 5G

- Added light. Sky light fills open air and fades into covered space, night dims it, and torches give warm light that does not change with the time of day. Creatures and dropped items are lit where they stand. F3 shows the light where the player stands.
- Added torches, which stand on solid blocks and drop when the block under them goes, and charcoal, smelted from logs, which also burns. A handle and charcoal make four torches anywhere.
- Added copper armor: a helm, mail and boots made at a workbench from copper. Armor is worn in three slots, shows above the hearts, reduces creature damage and wears with each hit.
- Added the gloamer, an original hostile creature that appears in the dark in Survival, chases and strikes the player, and fades in daylight.
- Moved saves to format version 7 for armor, torches and charcoal. Version 1–6 worlds open with no armor and are written as version 7 on their next save.

### Milestone 5F

- Changed the controls: Ctrl sprints, and a double tap of W sprints for hosts where Ctrl+W closes the window. Shift crouches. E opens and closes the inventory beside I. Q drops one of the held item and Ctrl+Q the whole stack. Mining and placing moved to the mouse only. Toggle sprint now applies to Ctrl.
- Added crouching: a slower walk, a lower view, and a guard that keeps the player on ledges. Crouching while holding a block places it against a workbench or furnace instead of using it.
- Added dropped items, which fall, float in water, combine, and are picked up by walking over them. Items that do not fit in the inventory from mining, creatures and broken furnaces now fall to the ground instead of being lost.
- Moved saves to format version 6 for dropped items. Version 1–5 worlds open with none and are written as version 6 on their next save.

### Milestone 5E

- Added the furnace, crafted from 8 cobblestone at a workbench. Its screen has slots for something to cook or smelt, fuel and the result, with a flame and progress arrow.
- Furnaces cook raw haunch and raw fowl into roast haunch and roast fowl, which restore twice as much food, smelt sand into glass and cobblestone into stone, and fire dirt into bricks. Logs, workbenches, planks and handles burn.
- Furnaces keep working while the world is open, away from the player and with the screen closed. Breaking one returns its contents to the inventory.
- Glass, stone and bricks can now be made in Survival.
- Moved saves to format version 5 for furnaces. Version 1–4 worlds open with no furnaces and are written as version 5 on their next save.

### Milestone 5D

- Added a food meter to Survival. Moving, sprinting, jumping, mining, striking and healing use up food, health regenerates only while the meter is nearly full, sprinting stops when it is low, and an empty meter wears health down to half a heart.
- Added wild berries from leaves, and raw haunches and raw fowl from creatures. Use a held food with the place control to eat it.
- Added two original passive creatures, the mossback and the pebblefowl, with their own models and textures. They spawn near the player by biome, wander, climb single blocks, avoid drops, float in water, and flee when struck.
- The remove control now strikes a targeted creature. Picks hit harder and wear with each strike. Defeated creatures drop meat into the inventory.
- Moved saves to format version 4 for food and hunger. Version 1–3 worlds open with a full food meter and are written as version 4 on their next save.
- Added facing angles and the nearest creature to the diagnostics overlay.

### Milestone 5C

- Added crafting from the inventory screen: oak planks, handles and a workbench anywhere, and timber, stone and copper picks at a placed workbench.
- Added the workbench block, with original textures, and original icons for handles and picks.
- Stone, cobblestone, bricks and copper now need a pick to drop anything, and copper needs a stone pick or better. Picks speed up these blocks and wear out after 48, 120 or 260 uses, shown by a bar under the slot.
- Moved saves to format version 3 for tools and their wear. Version 1 and 2 worlds open and are written as version 3 on their next save.
- Fixed the place control starting to mine when the selected hotbar slot was empty.

### Launcher

- Added a Node.js launcher that plays WildStrata in a Microsoft Edge app window, for PCs where Windows 11 Smart App Control blocks the unsigned Electron build. It saves worlds as files in the Electron data folder with the same atomic writes and backups.
- Added `pnpm install:shortcut` and `pnpm remove:shortcut` for desktop and Start menu shortcuts, and `pnpm launch` to run the launcher in a terminal.

### Milestone 5B

- Added Survival and Creative game modes, chosen when a world is created. Survival is the default for new worlds.
- Added a 36-slot inventory with stacks of 64, a hotbar and backpack screen (I), stack counts, and block consumption on placement.
- Added timed mining with per-material hardness, an original four-stage crack overlay, and drops collected into the inventory.
- Added health, fall damage, an air meter, drowning, natural recovery, a damage flash, and a death screen that respawns the player at the world spawn.
- Added a Creative material palette for choosing hotbar blocks.
- Moved saves to format version 2 with game mode, inventory stacks, health and air. Version 1 worlds open as Creative and keep their edits and hotbar.

### Iteration 5A

- Restored gameplay after a recoverable WebGL context interruption by rebuilding meshes within the existing per-frame budget.
- Allowed desktop shutdown after a settings write failure once the world save succeeds.
- Kept movement consistent at lower rendering frame rates using bounded 120 Hz physics catch-up.
- Recovered obstructed saved positions and returned out-of-bounds players to the world spawn.
- Marked camera and hotbar changes for autosave even when focus changes before the next frame.
- Rechecked terrain and save compatibility, Windows packaging, and browser controls. See the [regression report](BUG_REPORT.md) for performance samples and verification limits.

## 0.1.0

- Added a standalone Windows x64 game under the WildStrata name, with installer, portable and unpacked builds.
- Added multiple local worlds, sparse terrain changes, player and hotbar restoration, settings, autosave, atomic snapshots, and recovery from the previous valid save.
- Added world creation, selection, renaming, confirmed deletion, pause, saving, and fullscreen.
- Added a persistent day/night cycle, sky and fog lighting, and original synthesized sound effects.
- Preserved the Iteration 3 terrain generator as version 1, along with streaming, collision, water, and block editing.
- Added Vite, Vitest and Windows build verification in CI.
