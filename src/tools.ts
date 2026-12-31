// Agents' tools: every agent may do what the person can, whoever it is, by
// Matter's stamp of the call (`whoIs`) only where who it is changes the act.
import { win32 } from "node:path";
import { gluonKey } from "@matter/sdk";
import { Agents, Call, callLine, type Describers, implement, Person } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import { ANSWER_BYTES, bytesOf, projectPage } from "./answers.js";
import { notWhereItRuns, whoIs } from "./callers.js";
import { renameChat, startChat } from "./chats.js";
import { deleteNamed, deletionRequest } from "./deleting.js";
import { DeletionChanged, MessageTooLong } from "./errors.js";
import { PROJECT_GLUON } from "./gluons.js";
import { readPage, transcript } from "./journals.js";
import { addressed, message } from "./messages.js";
import { addressOf, type Conversation, titleOf } from "./model.js";
import { keyOf, openConversation, senderOf } from "./opening.js";
import {
  addGluon,
  addItems,
  createProject,
  editProject,
  readProject,
  removeGluon,
  removeItem,
} from "./projects.js";
import { Roster } from "./roster.js";
import { unmarked } from "./search.js";
import { projectTools } from "./service.js";
import { PAUSED_WORDS, standsAs } from "./states.js";
import { type Owner, Store } from "./store.js";

const PAGE = 50;

/** What `read` answers of a conversation's lines, oldest first: the page
 * before `before`, refused when its one message is longer than an answer
 * holds, with where to read on before it. */
export function readAnswer(
  lines: readonly { from: string | undefined; text: string }[],
  before?: number,
) {
  const page = readPage(lines, before);
  const answer = {
    lines: page.lines.map((line) => ({ from: line.from ?? "The person", text: line.text })),
    ...(page.before !== undefined ? { before: page.before } : {}),
  };
  return bytesOf(answer) > ANSWER_BYTES
    ? Effect.fail(
        new MessageTooLong({ ...(page.before !== undefined ? { before: page.before } : {}) }),
      )
    : Effect.succeed(answer);
}

/** How each conversation stands now, as an answer says it. */
const standings = Effect.gen(function* () {
  const { agents } = yield* (yield* Roster).live.get;
  return (each: Pick<Conversation, "key" | "paused">) => {
    const state = standsAs(each, agents[each.key]);
    return state === undefined ? {} : { state };
  };
});

/** What was said in a conversation, oldest first, from its agent's journal. */
const said = Effect.fn(function* (owner: Owner) {
  yield* openConversation(owner.conversation);
  const journal = yield* (yield* Roster).journal(keyOf(owner));
  return transcript(journal?.entries ?? [], yield* senderOf(owner));
});

/** Every project, a page from `from`, each with its conversations that have a state. */
const projectsFrom = Effect.fn(function* (from: number) {
  const store = yield* Store;
  const { projects, ...rest } = yield* store.findProjects(from);
  const { conversations } = yield* store.state.get;
  const stands = yield* standings;
  return {
    projects: projects.map((project) => {
      const states = conversations.flatMap((each) => {
        const { state } = each.project === project.id ? stands(each) : {};
        if (state === undefined) return [];
        return [{ ...(each.kind === "chat" ? { chat: each.id } : {}), title: each.name, state }];
      });
      return { ...project, ...(states.length ? { states } : {}) };
    }),
    ...rest,
  };
});

/** A project's conversations, its main one first, then its chats, newest first, a page from `from`. */
const conversationsOf = Effect.fn(function* (id: string, from: number) {
  const store = yield* Store;
  const project = yield* store.project(id);
  const main = yield* store.conversation(project.conversation);
  const newest = <T extends { at: number }>(list: T[]) => list.sort((a, b) => b.at - a.at);
  const chats = newest((yield* store.conversationsOf(id)).filter((each) => each.kind === "chat"));
  const listed = [main, ...chats];
  const page = listed.slice(from, from + PAGE);
  const stands = yield* standings;
  return {
    conversations: page.map((each) => ({
      ...(each.kind === "main" ? { project: id } : { chat: each.id }),
      title: each.name,
      ...stands(each),
    })),
    ...(from + page.length < listed.length ? { next: from + page.length } : {}),
  };
});

/** A link without a title names its site, never credentials or a query string. */
const itemName = (item: Parameters<typeof titleOf>[0]) =>
  item.title ?? (item.kind === "file" ? win32.basename(titleOf(item)) : new URL(item.url).hostname);
const lines = (text: string) => (text ? text.split("\n").length : 0);

export const projectToolLines = {
  createProject: ({ name, mainName }) =>
    Effect.succeed(
      name === mainName
        ? callLine`Create project ${name}`
        : callLine`Create ${name} with ${mainName} as its main agent`,
    ),
  item: Effect.fn(function* ({ project, item, remove }) {
    const kept = yield* (yield* Store)
      .project(project)
      .pipe(Effect.catchTag("PROJECT_NOT_FOUND", () => Effect.succeed(undefined)));
    if (!kept) return;
    const existing = kept.items.find(
      (each) => each.kind === item.kind && addressOf(each) === addressOf(item),
    );
    const named = itemName(existing ?? item);
    if (!named) return;
    if (remove) return existing ? callLine`Remove ${named} from ${kept.name}` : undefined;
    if (existing)
      return itemName(existing) === itemName(item)
        ? undefined
        : callLine`Rename ${itemName(existing)} to ${itemName(item)} in ${kept.name}`;
    return callLine`Add ${itemName(item)} to ${kept.name}`;
  }),
  gluon: Effect.fn(function* ({ project, gluon, remove }) {
    const kept = yield* (yield* Store)
      .project(project)
      .pipe(Effect.catchTag("PROJECT_NOT_FOUND", () => Effect.succeed(undefined)));
    if (!kept) return;
    const existing = kept.gluons.find((each) => gluonKey(each) === gluonKey(gluon));
    return remove
      ? existing
        ? callLine`Remove ${existing.title} from ${kept.name}`
        : undefined
      : existing
        ? undefined
        : callLine`Add ${gluon.title} to ${kept.name}`;
  }),
  startChat: Effect.fn(function* ({ project, title }) {
    const kept = yield* (yield* Store)
      .project(project)
      .pipe(Effect.catchTag("PROJECT_NOT_FOUND", () => Effect.succeed(undefined)));
    return kept ? callLine`Start ${title} in ${kept.name}` : undefined;
  }),
  renameChat: Effect.fn(function* ({ chat, title }) {
    const store = yield* Store;
    const kept = yield* store
      .chat(chat)
      .pipe(Effect.catchTag("CHAT_NOT_FOUND", () => Effect.succeed(undefined)));
    if (!kept || kept.name === title) return;
    const project = yield* store.project(kept.project);
    return callLine`Rename ${kept.name} to ${title} in ${project.name}`;
  }),
  editProject: Effect.fn(function* ({ project, name, mainName: named, section, instructions }) {
    const kept = yield* readProject(project).pipe(
      Effect.catchTag("PROJECT_NOT_FOUND", () => Effect.succeed(undefined)),
    );
    if (!kept) return;
    const changes: { field: string; line: string }[] = [];
    if (name !== undefined && name !== kept.name)
      changes.push({ field: "name", line: callLine`Rename ${kept.name} to ${name}` });
    if (named !== undefined && named !== kept.mainName)
      changes.push({
        field: "main agent",
        line: callLine`Rename ${kept.name}'s main agent to ${named}`,
      });
    const destination =
      section == null ? section : ((yield* (yield* Store).sectionNamed(section))?.name ?? section);
    if (destination !== undefined && destination !== kept.section)
      changes.push({
        field: "section",
        line: callLine`Move ${kept.name} to ${destination ?? "No section"}`,
      });
    if (instructions !== undefined && instructions !== kept.instructions)
      changes.push({
        field: "instructions",
        line: callLine`Replace ${kept.name}'s instructions (${lines(kept.instructions)} lines, now ${lines(instructions)})`,
      });
    if (changes.length <= 1) return changes[0]?.line;
    const fields = changes.map(({ field }) => field).join(", ");
    return callLine`Edit ${kept.name}: ${fields}`;
  }),
  message: Effect.fn(function* ({ to }) {
    const owner = yield* addressed(to).pipe(
      Effect.catchTag("PROJECT_NOT_FOUND", () => Effect.succeed(undefined)),
      Effect.catchTag("CHAT_NOT_FOUND", () => Effect.succeed(undefined)),
    );
    if (!owner) return;
    const project = yield* (yield* Store).project(owner.conversation.project);
    return owner.conversation.kind === "main"
      ? callLine`Write to ${project.name}'s main agent`
      : callLine`Write to ${owner.conversation.name} in ${project.name}`;
  }),
} satisfies Describers<typeof projectTools, Store>;

export const projectToolHandlers = implement(
  projectTools,
  {
    createProject: Effect.fn(function* ({ instructions = "", ...input }) {
      // Read for its refusal alone: an engine that isn't set up fails here,
      // in Matter's words, before the project is made.
      if (input.engine !== undefined) yield* Agents.options(input.engine);
      const project = yield* createProject({ ...input, instructions });
      yield* Call.attach({ gluon: { kind: PROJECT_GLUON, id: project.id } });
      return { id: project.id };
    }),
    find: Effect.fn(function* ({ project, query, from = 0 }) {
      const store = yield* Store;
      if (query === undefined)
        return project === undefined
          ? yield* projectsFrom(from)
          : yield* conversationsOf(project, from);
      const { found, next } = yield* store.search(query, { ...(project ? { project } : {}), from });
      return {
        found: found.map(({ lines, ...where }) => ({
          ...where,
          lines: lines.map((line) => ({
            from: line.author ?? "The person",
            text: unmarked(line.text),
          })),
        })),
        ...(next !== undefined ? { next } : {}),
      };
    }),
    read: Effect.fn(function* ({ conversation, before }) {
      const owner = yield* addressed(conversation);
      const page = yield* readAnswer(yield* said(owner), before);
      const kept = yield* (yield* Store).conversation(owner.conversation.id);
      return { ...page, ...(yield* standings)(kept) };
    }),
    readProject: ({ project, from }) =>
      Effect.map(readProject(project), (whole) => projectPage(whole, from)),
    item: Effect.fn(function* ({ project, item, remove }) {
      yield* remove ? removeItem(project, item) : addItems(project, [item]);
      return { items: (yield* (yield* Store).project(project)).items };
    }),
    gluon: Effect.fn(function* ({ project, gluon, remove }) {
      yield* remove ? removeGluon(project, gluon) : addGluon(project, gluon);
      return { gluons: (yield* (yield* Store).project(project)).gluons };
    }),
    startChat: ({ project, title }) =>
      Effect.map(startChat(project, title), (chat) => ({ chat: chat.id })),
    renameChat: ({ chat, title }) => renameChat(chat, title),
    editProject: Effect.fn(function* ({ project, ...edit }) {
      const replaced = yield* editProject(project, edit);
      const { name, mainName: named, section } = yield* readProject(project);
      // Empty instructions replaced leave nothing to restore, so no `replaced`.
      return { name, mainName: named, section, ...(replaced ? { replaced } : {}) };
    }),
    delete: Effect.fn(function* ({ target }) {
      // What goes is checked before the person is asked, so they aren't asked
      // for what would be refused, and again after they answer: anything other
      // than what they were asked about deletes nothing.
      yield* notWhereItRuns(yield* whoIs, target);
      const asked = yield* deletionRequest(target);
      yield* Person.confirm(asked.card);
      // What goes is what they were asked about; work that ended or began meanwhile changes nothing.
      if (!Equal.equals((yield* deletionRequest(target)).goes, asked.goes))
        return yield* new DeletionChanged();
      yield* deleteNamed(target);
      return { deleted: target };
    }),
    message: Effect.fn(function* ({ to, text }) {
      const { within, project, written } = yield* message(yield* whoIs, to, text);
      // The project written to shows under the call, but to one of its own agents.
      if (!within) yield* Call.attach({ gluon: { kind: PROJECT_GLUON, id: project } });
      return { ...written, ...(written.held ? { state: PAUSED_WORDS } : {}) };
    }),
  },
  { describe: projectToolLines },
);
