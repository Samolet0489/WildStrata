# Changelog

## Unreleased · Iteration 5A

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
