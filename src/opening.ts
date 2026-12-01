// How Projects gets each of its agents from Matter: who the agent is told it
// is, under which name, and what stops it from opening.
import type { AgentEngine } from "@matter/sdk";
import { Agents, Quark } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { ChatDeleting, ForkNotMade, ProjectDeleting } from "./errors.js";
import { conversationDescriptor } from "./instructions.js";
import { agentName, type Chat, type Conversation, type Project } from "./model.js";
import { problemOf } from "./problem.js";
import { type Identity, Roster } from "./roster.js";
import { type Owner, Store } from "./store.js";

export const keyOf = (owner: Owner) => owner.conversation.key;
export const projectOf = (owner: Owner) => owner.conversation.project;

/** How many agents Projects asks Matter for at once. */
export const OPENING_AT_ONCE = 8;
/** The engine an agent runs on now: as Matter says while it's open, else what it was made on. */
export const engineOf = Effect.fn(function* (key: string, made: AgentEngine) {
  const journal = yield* (yield* Roster).journal(key);
  return journal?.state.engine ?? made;
});
/** The project's main agent's name, as the person names it: every agent of the project's. */
export const mainName = Effect.fn(function* (project: Pick<Project, "conversation">) {
  return (yield* (yield* Store).conversation(project.conversation)).name;
});
/** The name `owner`'s agent bears and signs what it writes and its replies with. */
export const senderOf = Effect.fn(function* (owner: Owner) {
  const main = yield* mainName(yield* (yield* Store).project(projectOf(owner)));
  return agentName(
    main,
    owner.conversation.kind,
    yield* engineOf(owner.conversation.key, owner.conversation.engine),
  );
});

/** The agent Matter made for a chat's fork, found by its key alone: opening
 * it with what Projects tells it before then would make a fresh one. Not
 * there, the chat says so on every try until it is, or the person deletes it. */
const findFork = Effect.fn(function* (chat: Chat) {
  const roster = yield* Roster;
  const made = (yield* Agents.list).some((each) => each.key === chat.key);
  if (!made) {
    const failure = new ForkNotMade();
    yield* roster.trouble(chat.key, "problem", problemOf(failure));
    return yield* failure;
  }
  yield* (yield* Store).forkFound(chat.id);
});

/** Matter's handle of a conversation's agent, told who it is as things stand
 * now. Refused for a chat or a project that goes. */
export const openConversation = Effect.fn(function* (conversation: Conversation) {
  const store = yield* Store;
  const roster = yield* Roster;
  if (yield* roster.isGoing(conversation.id)) return yield* new ChatDeleting();
  if (yield* roster.isGoing(conversation.project)) return yield* new ProjectDeleting();
  if (conversation.kind === "chat" && (yield* store.awaitsFork(conversation.id)))
    yield* findFork(conversation);
  return yield* roster.openConversation(
    conversation.key,
    { kind: "conversation", project: conversation.project, conversation: conversation.id },
    yield* descriptorOf(conversation),
  );
});

/** Who a conversation's agent is told it is, as things stand now. */
const descriptorOf = Effect.fn(function* (conversation: Conversation) {
  const project = yield* (yield* Store).project(conversation.project);
  return conversationDescriptor(
    project,
    yield* mainName(project),
    conversation,
    yield* senderOf({ kind: "conversation", conversation }),
  );
});

/** Opens a conversation's agent and follows it for the run, as showing it
 * does: Matter's side finds a turn a quit cut off and carries it on, and the
 * sidebar says how it stands from the start. Not a fork's chat, which Matter
 * makes itself; a refusal shows when it opens. */
export const follow = Effect.fn(function* (conversation: Conversation) {
  const store = yield* Store;
  if (conversation.kind === "chat" && (yield* store.awaitsFork(conversation.id))) return;
  yield* openConversation(conversation);
});

/** Gets an agent again with what it's told now, which it takes before its
 * next prompt, starting no turn. */
export const reopen = Effect.fn(function* (owner: Identity) {
  const store = yield* Store;
  return yield* openConversation(yield* store.conversation(owner.conversation));
});

/** Tells the conversations' agents what they're told now. One open is got
 * again; one closed takes it in Matter's record alone, unopened, in the
 * background, so an edit waits on no closed chat and a card or a stamp names
 * it as it is called now. A fork's chat Matter hasn't made yet is left: it
 * takes it as it is found. One that can't be got again says so on itself. */
export const retellAll = Effect.fn(function* (conversations: readonly Conversation[]) {
  const store = yield* Store;
  const roster = yield* Roster;
  const open = yield* Effect.forEach(conversations, (each) =>
    Effect.map(roster.journal(each.key), (journal) => journal !== undefined),
  );
  yield* Effect.forEach(
    conversations.filter((_, at) => open[at]),
    (each) => Effect.ignore(openConversation(each)),
    { concurrency: OPENING_AT_ONCE, discard: true },
  );
  const closed = conversations.filter((_, at) => !open[at]);
  // Read again as it is applied: a rename meanwhile is what it is told.
  const tell = (each: Conversation) =>
    roster
      .retold(
        each.key,
        Effect.gen(function* () {
          const now = yield* store.conversation(each.id);
          if (now.kind === "chat" && (yield* store.awaitsFork(now.id))) return undefined;
          return yield* descriptorOf(now);
        }),
      )
      .pipe(Effect.ignore);
  if (closed.length > 0)
    yield* Quark.background(
      Effect.forEach(closed, tell, { concurrency: OPENING_AT_ONCE, discard: true }),
    );
});

/** The project's agents told what they're told now (`retellAll`). */
export const retell = Effect.fn(function* (project: string) {
  yield* retellAll(yield* (yield* Store).conversationsOf(project));
});
