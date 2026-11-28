# WildStrata

- Read `ROADMAP.md` and `README.md` before beginning an iteration. Verify the previous milestone against its acceptance criteria and stop at the active milestone.
- Keep terrain generation, chunk streaming, the CPU mesher, ray picking, and player physics independent of the DOM. Keep GPU buffers inside the renderer and browser input inside the client entry point.
- Preserve deterministic generation for a seed and absolute coordinates. Preserve a compatible generator or migrate explicitly when changing terrain versions. Generate structures independently of chunk load order and apply sparse edits afterward.
- Keep chunk work bounded per frame, invalidate affected face neighbors, and release voxel data and GPU buffers when chunks unload or a world closes. Keep unavailable terrain closed to collision.
- Preserve stable block IDs and versioned sparse save records. Use original art, assets, and game content.
- Keep Electron filesystem access in the main process, within application data. Validate IPC senders and inputs. Preserve atomic snapshot replacement and recovery.
- Run `pnpm test`, `pnpm typecheck`, and `pnpm build`. For changes to gameplay or presentation, test controls with `pnpm preview`. For desktop changes, run `pnpm build:desktop` and exercise the packaged game when possible.
- Update the README, roadmap, and changelog with completed criteria, manual checks, measured performance, and verification limits. Keep build outputs and local saves out of Git.
