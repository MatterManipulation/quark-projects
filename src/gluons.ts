// Projects offered as gluons: found by name, described from what the window
// reads, and told to Matter again as what a holder sees of one changes.
import { Gluons, implement } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Stream from "effect/Stream";
import type { Store as Stored } from "./model.js";
import { Roster } from "./roster.js";
import type { LiveState } from "./service.js";
import { projectGlance } from "./states.js";
import { Store } from "./store.js";

export const PROJECT_GLUON = "project";
export const ProjectGluon = Gluons.of(PROJECT_GLUON);

/** A project as Matter shows it wherever it is held; none once it is gone. */
function glance(store: Stored, agents: LiveState["agents"], id: string) {
  const project = store.projects.find((each) => each.id === id);
  const main = project && store.conversations.find((each) => each.id === project.conversation);
  if (!project || !main) return undefined;
  return projectGlance(
    project,
    main,
    store.conversations.filter((each) => each.project === id),
    agents,
  );
}

/** A name's words as a search folds them: lowercase, without accents. */
const wordsOf = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
/** Whether every word of `query` starts a word of `name`: any name for no
 * query, none for a query with no word in it. */
function named(name: string, query: string) {
  const starts = wordsOf(query);
  if (starts.length === 0) return query.trim() === "";
  const words = wordsOf(name);
  return starts.every((start) => words.some((word) => word.startsWith(start)));
}

export const offerProjects = Effect.gen(function* () {
  const store = yield* Store;
  const roster = yield* Roster;
  return implement(ProjectGluon, {
    /** Projects whose names hold every word of `query` as a word's start, or
     * every project with none, newest first. */
    find: ({ query = "", limit }) =>
      Effect.map(store.state.get, ({ projects }) => {
        const found = projects.filter((each) => named(each.name, query)).reverse();
        return {
          items: found.slice(0, limit).map(({ id, name }) => ({ id, title: name })),
          more: found.length > limit,
        };
      }),
    describe: ({ id }) =>
      Effect.gen(function* () {
        const described = glance(yield* store.state.get, (yield* roster.live.get).agents, id);
        return described ?? { gone: true as const };
      }),
  });
});

/** Tells Matter of each project whose description changed, one that went
 * too, for the run: whoever holds one sees it described again, and no other. */
export const tellChanges = Effect.gen(function* () {
  const store = yield* Store;
  const roster = yield* Roster;
  const described = Effect.gen(function* () {
    const stored = yield* store.state.get;
    const { agents } = yield* roster.live.get;
    return new Map(stored.projects.map(({ id }) => [id, glance(stored, agents, id)] as const));
  });
  yield* Stream.merge(store.state.changes, roster.live.changes).pipe(
    Stream.mapEffect(() => described),
    Stream.mapAccum(
      () => new Map<string, ReturnType<typeof glance>>(),
      (before, now) =>
        [
          now,
          [...new Set([...before.keys(), ...now.keys()])].filter(
            (id) => !Equal.equals(before.get(id), now.get(id)),
          ),
        ] as const,
    ),
    Stream.runForEach((id) => Gluons.changed(PROJECT_GLUON, id)),
  );
});
