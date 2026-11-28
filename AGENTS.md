# Cairn Field

- Read `ROADMAP.md` and `README.md` before beginning an iteration. Verify the previous milestone against its acceptance criteria and stop at the active milestone.
- Keep terrain generation, chunk streaming, the CPU mesher, ray picking, and player physics independent of the DOM. Keep GPU buffers inside the renderer and browser input inside the client entry point.
- Preserve deterministic generation for the same seed and absolute coordinates unless an iteration explicitly changes the terrain format. Generate structures independently of chunk load order and reapply session edits afterward.
- Keep chunk work bounded per frame, invalidate affected face neighbors when terrain changes, and release voxel data and GPU buffers when chunks unload. Keep unavailable terrain closed to collision.
- Preserve stable block IDs and sparse edit records. Use original art, assets, and game content.
- Run `pnpm test`, `pnpm typecheck`, and `pnpm build`. For changes to gameplay or presentation, run the built game with `pnpm preview` and test the affected controls in a browser.
- Update the README and roadmap with manual checks, completed criteria, measured performance where available, and verification limits.
