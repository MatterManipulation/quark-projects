# Projects

Projects with a folder, instructions, files, links, gluons, and Matter-backed agent conversations. Code, types, Biome, and tests are the reference.

- **No agent-facing prose docs:** do not create or expand `AGENTS.md`, `DESIGN.md`, or internal `docs/` maps or checklists without checking with Alex first.

## Working here

- With npm 12+ and `~/.matter/bin` on `PATH`: `npm install`, `npm run validate` (`npm test` while iterating; `matter-quark link` after installs or Matter updates). Kit docs live under `node_modules/@matter/sdk/.kit/docs/` (`quark-contract.md`, `building-quarks.md`).
- **Throwaway Matter only:** `home=$(matter-quark home)`, start Matter with `MATTER_HOME="$home"`, then `MATTER_HOME="$home" "$home/bin/matter-quark" dev` and `"$home/bin/matter-quark" mcp`. Never touch `~/.matter` or the person's Matter; stop only processes you started, by PID; never print secrets.
- **Tests:** `test/stores.ts` opens temp SQLite stores; `test/harness.ts` runs scripted agents on `TestClock` (do not grow scripted agents beyond kit gaps).

## Non-obvious traps

- Matter owns conversation journals; streamed replies must not trigger stored SQLite writes (`src/heard.ts`, `src/journals.ts`).
- SQLite writes publish window snapshots only after commit (`src/store.ts`).
- Forgetting an agent ends its scope and removes its live state (`src/roster.ts`).

## Git and publishing

- Work on a branch; commit locally, push only when asked. Keep tool descriptions, failure guidance, and `skills/` updated with behavior changes.
- `MatterManipulation/quarks` pins a commit: raise `version`, merge to `main`, then move the pin.
