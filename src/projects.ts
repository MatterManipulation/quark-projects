// A project: making it with its main agent, what the person and its agents
// change of it, what it holds for its agents, and its going.
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { AgentEngine, GluonRef } from "@matter/sdk";
import { gluonKey } from "@matter/sdk";
import { Agents, Quark } from "@matter/sdk/backend";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import {
  AgentNotFound,
  GluonGone,
  GluonLimit,
  ItemFileMissing,
  ItemLimit,
  ProjectDeleting,
} from "./errors.js";
import { newId } from "./ids.js";
import { GLUONS_PER_PROJECT, type Item } from "./model.js";
import { mainName, openConversation, retell } from "./opening.js";
import { Roster } from "./roster.js";
import { Store } from "./store.js";

/** A section by its name, with the ID it takes if none has that name yet. */
const sectionNamed = (name: string) => Effect.map(newId, (id) => ({ id, name }));

/** The engine Matter makes the agent under `key` on when no engine is
 * asked for: the person's default, the one Matter's own conversation uses.
 * Matter records the agent as it opens; Projects then opens it as its own. */
const defaultEngine = Effect.fn(function* (key: string, folder: string) {
  const agent = yield* Agents.open({ key, name: "Main", folder });
  const first = yield* Stream.runHead(agent.changes);
  return Option.getOrUndefined(first)?.value.state.engine;
}, Effect.scoped);

/** A project and its main agent, made on `engine` or, without one, on the
 * person's default, and named as the person did or by its engine's name; in
 * the section of that name if the person gave one; refused, leaving nothing,
 * when Matter can't make the agent. */
export const createProject = Effect.fn(function* (input: {
  name: string;
  mainName?: string | undefined;
  folder: string;
  engine?: AgentEngine | undefined;
  instructions: string;
  section?: string | undefined;
}) {
  const store = yield* Store;
  const id = yield* newId;
  const { mainName: asked, engine: chosen, section, ...made } = input;
  const given = made.folder.trim();
  made.folder =
    given === "~"
      ? homedir()
      : given.startsWith("~/") || (process.platform === "win32" && given.startsWith("~\\"))
        ? join(homedir(), given.slice(2))
        : given;
  const key = `m${id}`;
  const engine = chosen ?? (yield* defaultEngine(key, made.folder));
  if (engine === undefined) return yield* new AgentNotFound({ agent: "named" });
  const named = asked ?? (yield* Agents.engines).find((each) => each.id === engine)?.name ?? engine;
  const main = { id: yield* newId, key, name: named, engine };
  yield* store.createProject(
    { id, ...made },
    main,
    yield* Clock.currentTimeMillis,
    section === undefined ? undefined : yield* sectionNamed(section),
  );
  const project = yield* store.project(id);
  yield* openConversation(yield* store.conversation(project.conversation)).pipe(
    Effect.tapError(() => unmake(main.key, store.deleteProject(id))),
  );
  return project;
});
/** Takes back what was made for an agent Matter couldn't make: its rows, and
 * what Projects held of it. What stays is logged, and shows as it is. */
export const unmake = <E>(key: string, rows: Effect.Effect<void, E>) =>
  Effect.gen(function* () {
    yield* rows.pipe(
      Effect.catch((failure) => Effect.logWarning("What couldn't start wasn't removed", failure)),
    );
    yield* (yield* Roster).forget(key);
  });

/** The person moves a project: into the section of that name, made if there
 * is none, or out of any, and before `before` or at that group's end. */
export const moveProject = Effect.fn(function* (
  project: string,
  section: string | null,
  before: string | null,
) {
  yield* (yield* Store).moveProject(
    project,
    section === null ? null : yield* sectionNamed(section),
    before,
  );
});

/** Edits a project, in one step, whoever asks: what `edit` leaves out stays,
 * and a section by name is made if there is none. Its agents take new names
 * and instructions before their next prompt (`retell`); a new section
 * alone leaves them be.
 * Answers the instructions it replaced, when it did. */
export const editProject = Effect.fn(function* (
  id: string,
  edit: {
    name?: string | undefined;
    mainName?: string | undefined;
    instructions?: string | undefined;
    section?: string | null | undefined;
  },
) {
  const { name, mainName: named, instructions, section } = edit;
  const { replaced, told } = yield* (yield* Store).editProject(id, {
    ...(name === undefined ? {} : { name }),
    ...(named === undefined ? {} : { mainName: named }),
    ...(instructions === undefined ? {} : { instructions }),
    ...(section === undefined
      ? {}
      : { section: section === null ? null : yield* sectionNamed(section) }),
  });
  if (told) yield* retell(id);
  return replaced;
});
/** A project as it stands, as an agent reads it: its section by name. */
export const readProject = Effect.fn(function* (id: string) {
  const store = yield* Store;
  const project = yield* store.project(id);
  return {
    name: project.name,
    mainName: yield* mainName(project),
    folder: project.folder,
    section: yield* store.sectionOf(id),
    instructions: project.instructions,
    items: project.items,
    gluons: project.gluons,
  };
});

export const deleteProject = Effect.fn(function* (id: string) {
  const store = yield* Store;
  const roster = yield* Roster;
  yield* roster.whileGoing(
    id,
    new ProjectDeleting(),
    Effect.uninterruptible(
      Effect.gen(function* () {
        const conversations = yield* store.conversationsOf(id);
        const keys = [
          ...conversations.filter((each) => each.kind === "chat"),
          ...conversations.filter((each) => each.kind === "main"),
        ].map((each) => each.key);
        yield* roster.remove(keys);
        yield* store.deleteProject(id);
        for (const key of keys) yield* roster.forget(key);
      }),
    ),
  );
});

/** Why `item` can't be added, if it can't: a file must be where it was picked. */
const missing = (item: Item) =>
  item.kind === "link"
    ? Effect.succeed(undefined)
    : Effect.promise(async () => {
        const there =
          isAbsolute(item.path) &&
          (await stat(item.path).then(
            () => true,
            () => false,
          ));
        return there ? undefined : new ItemFileMissing({ path: item.path });
      });
/** Files and links for the project's agents, who are told once for them all.
 * One that can't be kept leaves the others, and why is said once they are
 * told. It goes on for the run, not for whoever asked: a person who opens
 * another project meanwhile ends the call, not the adding. */
export const addItems = Effect.fn(function* (project: string, items: readonly Item[]) {
  const adding = Effect.gen(function* () {
    const gone = yield* Effect.forEach(items, missing, { concurrency: "unbounded" });
    const there = items.filter((_, at) => !gone[at]);
    const fits = there.length === 0 || (yield* (yield* Store).addItems(project, there));
    if (there.length > 0) yield* retell(project);
    const why = gone.find((each) => each !== undefined) ?? (fits ? undefined : new ItemLimit());
    if (why) return yield* why;
  });
  // Its failure is the caller's to say, not the log's.
  yield* yield* Fiber.join(yield* Quark.background(Effect.exit(adding)));
});
export const removeItem = Effect.fn(function* (project: string, item: Item) {
  yield* (yield* Store).removeItem(project, item);
  yield* retell(project);
});

/** Changes the project's gluons as `edit` makes them of those it holds as
 * the change is saved: each agent of the project takes them before its next
 * prompt. */
const changeGluons = <E>(
  project: string,
  edit: (held: readonly GluonRef[]) => Result.Result<readonly GluonRef[], E>,
) =>
  Effect.gen(function* () {
    if (yield* (yield* Store).changeGluons(project, edit)) yield* retell(project);
  });
const isThe = (gluon: GluonRef) => (each: GluonRef) => gluonKey(each) === gluonKey(gluon);

/** A gluon for the project's agents, after those it holds; one it holds stays where it is. */
export const addGluon = (project: string, gluon: GluonRef) =>
  changeGluons(project, (held) =>
    held.some(isThe(gluon))
      ? Result.succeed(held)
      : held.length >= GLUONS_PER_PROJECT
        ? Result.fail(new GluonLimit())
        : Result.succeed([...held, gluon]),
  );
export const removeGluon = (project: string, gluon: GluonRef) =>
  changeGluons(project, (held) =>
    held.some(isThe(gluon))
      ? Result.succeed(held.filter((each) => !isThe(gluon)(each)))
      : Result.fail(new GluonGone()),
  );
/** The project's gluons as the person's window shows them, in their order. */
export const setGluons = (project: string, gluons: readonly GluonRef[]) =>
  changeGluons(project, () =>
    gluons.length > GLUONS_PER_PROJECT ? Result.fail(new GluonLimit()) : Result.succeed(gluons),
  );
