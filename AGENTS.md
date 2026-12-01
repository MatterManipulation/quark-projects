# Projects

Each project is a folder, the person's instructions, files, links and gluons, a main conversation and chats, each with its own Matter agent. Matter owns their journals. The README and `quark.json` guides describe behavior; `DESIGN.md` records decisions.

## Working here

- With npm 12 or later (Matter's own is in `<Matter home>/kit/<sha>/bin`) and the installed Matter's `bin` on PATH (`~/.matter/bin` by default): `npm install`, then `npm run validate` (type check, tests, Biome). `npm test` alone while iterating. `matter-quark link` after an npm install or a Matter update.
- The kit is under `node_modules/@matter/<package>/.kit/`: a path the contract names in `src/sdk/` or `src/testing/` is there (the test API is `@matter/testing/.kit/api.ts`).
- Run it in a throwaway Matter, never the person's: `home=$(matter-quark home)`, start Matter on it (macOS: `MATTER_HOME="$home" /Applications/Matter.app/Contents/MacOS/Matter`; Linux: `MATTER_HOME="$home" matter`), then `MATTER_HOME="$home" "$home/bin/matter-quark" dev` installs each change. `"$home/bin/matter-quark" mcp` connects you to that Matter: `matter_window_open` opens the quark, `matter_screenshot` shows you its window. Quit that Matter and remove the home when done.

## Owners

- `src/model.ts`: schemas, limits, explicit conversation references and message framing.
- `src/store.ts`, `src/store/`: the SQLite store, search index and window snapshot; writes publish after commit.
- `src/roster.ts`: one entry per agent key, owning its handle, journal subscription, open/send order and visible failures. Forgetting an agent ends its scope and removes its live state.
- `src/opening.ts`, `src/instructions.ts`: opening agents and what each is told. Open agents take project edits before their next prompt, the rest when opened.
- `src/heard.ts`, `src/journals.ts`: the ordered journal reader, titles, latest answers, search lines and the person's latest message. Streamed replies cause no stored writes.
- `src/delivery.ts`, `src/messages.ts`: durable ordered delivery on each receiving conversation's budget.
- `src/projects.ts`, `src/chats.ts`, `src/deleting.ts`: domain operations. Services, tools and inbox are thin adapters.
- `src/states.ts`: conversation and project standing, from Matter's `AgentStatus.standing` and its words: failure, then what waits on the person (Matter's three, then Projects' own pause), then work, waiting on its own work, a plan, idle.
- `src/rail.ts`: pinned chats in pin order, active chats newest first, archived chats by archive time. Only the person's pin/archive choice is stored.

## Rules

`DESIGN.md`'s Rules hold what a change keeps: identity and access, storage and startup, the window and deletion, forks, sections and order, dragging, names and instructions, files, links and gluons, the inbox for other quarks, gluons and the palette. Read the part you change.

## Tests

Pure rules are tested directly. `test/stores.ts` opens real temporary SQLite stores; `test/harness.ts` runs the quark on the test clock with scripted agents. The native host tests cover tools, stamped identities, palette, gluons and restart. Window tests assert roles, labels and visible content over a run port, standing in for Matter's conversation only. Wait on observable events, never time. Keep scripted agents only until the kit can play those same signals; do not grow it.

## How we work

The standards are `node_modules/@matter/sdk/.kit/docs/building-quarks.md`; the contract is `quark-contract.md` beside it, and `matter_quark_guide` is the guide Matter's agent reads. Read the standards before changing code, tests, UI or text, and their Reviewing section before reviewing.

- `main` is what people install, and pushing it publishes. Work on a branch.
- A change in behaviour gets another agent's review before it merges. Fix what a person or an agent would plausibly hit, or what crosses a security boundary; the rest is one line in your report.
- Before "done", look at every surface you touched in a dev Matter, in every state, dark and light, narrow and wide. What a tool call leaves in a conversation is a surface: have an agent use the tools and read its whole reply.
- Agents and people do the same things. Every act on the work has its tool, one act per tool, and a tool's answer names what acts on it next. No tool for what only arranges the person's view. Only approvals stay the person's.
- Less machinery: the smallest change that makes the product true, also against a reviewer's fuller proposal. A rare edge gets a sentence, not code.
- A rebuild keeps what it had. Set the old tools and behaviours beside the new before calling it done.
- Versioned stored shapes. A shape that changes raises its version and brings each older one to it after a copy; a file from a newer version, or without one, is refused unchanged with a coded failure (the contract's A stored shape that changes, and A database of its own).
- No slop. Plain words, one idea per sentence, nothing said twice. An action is a plain verb and its object ("Generate name").
- The README is for someone choosing and using the quark; `AGENTS.md`, `DESIGN.md` and `docs/` are for building it. Tool descriptions, guidance and the skill change in the same commit as the behaviour.
- Never touch the person's own Matter, its home or any quark's data there. Stop only processes you started, by PID. Never print a secret.
- Say "done" or "confirmed" only for what you ran or traced, and say what you didn't run.

### Publishing

Matter's own marketplace (`MatterManipulation/quarks`) lists this repository. People install from `main`; `README.md` and any `screenshots/` make its page. Matter offers an update whenever `main` changes, whatever `version` says: raise the version in the push that publishes.
