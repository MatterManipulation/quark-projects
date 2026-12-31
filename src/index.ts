import { Agents, defineQuark, Forks, implement, Palette, Quark } from "@matter/sdk/backend";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { projectInbox } from "../public/projects.js";
import { views } from "../ui/views.js";
import {
  continueConversation,
  deleteChat,
  forkChat,
  keep,
  renameChat,
  retryConversation,
  startChat,
} from "./chats.js";
import { flushSoon } from "./delivery.js";
import { offerProjects, ProjectGluon, tellChanges } from "./gluons.js";
import { hearing } from "./heard.js";
import { inbox } from "./inbox.js";
import { nameChat, nameProject, nameSection } from "./naming.js";
import { follow, OPENING_AT_ONCE, openConversation } from "./opening.js";
import { paletteOf } from "./palette.js";
import {
  addItems,
  createProject,
  deleteProject,
  editProject,
  moveProject,
  removeItem,
  setGluons,
} from "./projects.js";
import { Roster } from "./roster.js";
import { commands, projectsService, projectTools } from "./service.js";
import { Store } from "./store.js";
import { projectToolHandlers } from "./tools.js";

/** Matter's palette finds the projects and what each one's rail shows, as
 * they stand: published again as either changes, for the run. Matter sends
 * on only an index that differs from the last. */
const indexing = Effect.gen(function* () {
  const store = yield* Store;
  yield* store.state.changes.pipe(
    Stream.runForEach(() =>
      Effect.gen(function* () {
        const entries = paletteOf(yield* store.state.get);
        yield* Palette.publish(entries, { search: Palette.search(views.projects, "find") });
      }).pipe(
        Effect.catch((failure) => Effect.logWarning("The palette's index wasn't taken", failure)),
      ),
    ),
  );
});

/** How long Matter carries a cut-off turn on by itself: an older one waits for the person. */
const CARRIES_ON_MS = 24 * 60 * 60 * 1000;

const resuming = Effect.gen(function* () {
  const store = yield* Store;
  const { conversations } = yield* store.state.get;
  const recent = new Set(
    yield* store.writtenSince((yield* Clock.currentTimeMillis) - CARRIES_ON_MS),
  );
  const opening = [
    ...conversations
      .filter((each) => recent.has(each.id))
      .map((each) =>
        follow(each).pipe(
          Effect.tapError((failure) =>
            Effect.logWarning("Couldn't open a conversation's agent at start", failure),
          ),
        ),
      ),
  ];
  yield* Quark.background(
    Effect.forEach(opening, (each) => Effect.ignore(each), {
      concurrency: OPENING_AT_ONCE,
      discard: true,
    }),
  );
  yield* Effect.forEach(yield* store.waitingToGo(), flushSoon, { discard: true });
});

export default defineQuark({
  commands,
  services: [projectsService, projectInbox.v1, projectTools, ProjectGluon, Forks],
  provide: Roster.layer.pipe(Layer.provideMerge(Store.layer)),
  start: Effect.gen(function* () {
    const store = yield* Store;
    const roster = yield* Roster;
    yield* Effect.forkScoped(hearing);
    yield* Effect.forkScoped(indexing);
    yield* Effect.forkScoped(tellChanges);
    yield* resuming;
    yield* roster.live.change((draft) => {
      draft.ready = true;
    });
    return [
      yield* inbox,
      yield* offerProjects,
      implement(Forks, { fork: ({ from }) => forkChat(from) }),
      projectToolHandlers,
      implement(projectsService, {
        state: store.state,
        live: roster.live,
        createProject,
        moveProject: ({ project, section, before }) => moveProject(project, section, before),
        renameSection: ({ section, name }) => store.renameSection(section, name),
        moveSection: ({ section, direction }) => store.moveSection(section, direction),
        editProject: ({ project, ...edit }) => Effect.asVoid(editProject(project, edit)),
        setInstructions: ({ project, instructions }) =>
          Effect.asVoid(editProject(project, { instructions })),
        deleteProject: ({ project }) => deleteProject(project),
        addItems: ({ project, items }) => addItems(project, items),
        removeItem: ({ project, item }) => removeItem(project, item),
        setGluons: ({ project, gluons }) => setGluons(project, gluons),
        continue: ({ conversation }) => continueConversation(conversation),
        retry: ({ conversation }) => retryConversation(conversation),
        startChat: ({ project }) => startChat(project),
        renameChat: ({ chat, title }) => renameChat(chat, title),
        nameChat: ({ chat }) => nameChat(chat),
        nameProject: ({ project }) => nameProject(project),
        nameSection: ({ section }) => nameSection(section),
        deleteChat: ({ chat }) => deleteChat(chat),
        openConversation: ({ conversation }) =>
          Effect.asVoid(Effect.flatMap(store.conversation(conversation), openConversation)),
        keep: ({ item, as }) => keep(item, as),
        // What the window shows of each, picked: Matter's next fields reach no one.
        engines: () =>
          Effect.map(Agents.engines, (all) =>
            all.map(({ id, name, fork, asksEveryTime }) => ({ id, name, fork, asksEveryTime })),
          ),
        search: ({ query }) =>
          Effect.map(store.search(query), ({ found, next }) => ({
            found,
            more: next !== undefined,
          })),
      }),
    ];
  }),
});
