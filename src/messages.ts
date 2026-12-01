// Who writes to whom: the agent a reference names, written to by anyone,
// and another quark writing to a project's main agent through the inbox.
import * as Effect from "effect/Effect";
import type { Who } from "./callers.js";
import { deliver, flushSoon, notGoing, projectNotGoing, waiting } from "./delivery.js";
import { OwnConversation } from "./errors.js";
import type { ConversationRef, Writer } from "./model.js";
import { keyOf, projectOf } from "./opening.js";
import { type Owner, Store } from "./store.js";

/** How other agents of its project name an agent. */
const refOf = (owner: Owner): ConversationRef =>
  owner.conversation.kind === "main"
    ? { project: owner.conversation.project }
    : { chat: owner.conversation.id };

export const addressed = Effect.fn(function* (ref: ConversationRef) {
  const store = yield* Store;
  if ("project" in ref) {
    const main = yield* store.conversation((yield* store.project(ref.project)).conversation);
    return { kind: "conversation", conversation: main } satisfies Owner;
  }
  return { kind: "conversation", conversation: yield* store.chat(ref.chat) } satisfies Owner;
});

/** Who `who` writes as to `to`'s agent: the agent Matter stamped, and for
 * one of Projects' own, where it wrote, so the receiver can answer there.
 * Refused for one writing to itself or whose chat or project goes. */
const writerOf = Effect.fn(function* (who: Who, to: Owner) {
  if (who.kind === "other") return { kind: "agent", agent: who.agent } satisfies Writer;
  yield* notGoing(who.conversation);
  if (keyOf(to) === keyOf(who)) return yield* new OwnConversation();
  return { kind: "agent", agent: who.agent, at: refOf(who) } satisfies Writer;
});

/** `who`'s words to the agent of the conversation `to` names, and whether
 * they stay in the writer's own project. */
export const message = Effect.fn(function* (who: Who, to: ConversationRef, text: string) {
  const target = yield* addressed(to);
  const writer = yield* writerOf(who, target);
  const written = yield* deliver(target, writer, text);
  const within = who.kind === "conversation" && projectOf(who) === projectOf(target);
  return { within, project: projectOf(target), written };
});

/** Words for a project's main agent from another quark, through the inbox. */
export const writeToMain = Effect.fn(function* (project: string, writer: Writer, text: string) {
  const store = yield* Store;
  // Whether there is such a project is said before what is wrong with the words.
  yield* store.project(project);
  yield* projectNotGoing(project);
  const message = yield* waiting(writer, text);
  const { held, key } = yield* store.queueMain(project, message);
  if (!held) yield* flushSoon(key);
  return { message: message.id, held };
});
