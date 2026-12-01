// What reaches an agent through Projects: each message waits in the store
// until its agent's journal keeps it, and goes in that agent's own order.
import { Quark } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { ChatDeleting, ProjectDeleting } from "./errors.js";
import { newId } from "./ids.js";
import { type Conversation, said, type Writer } from "./model.js";
import { keyOf, openConversation } from "./opening.js";
import { problemOf } from "./problem.js";
import { passing, Roster } from "./roster.js";
import { type Owner, Store, type Waiting } from "./store.js";

/** `writer`'s words as one message waiting to go, under an ID of its own:
 * its text as its agent reads it, refused unless it fits one, and the agent
 * Matter stamped, passed on as its `from`. */
export const waiting = Effect.fn(function* (writer: Writer, text: string) {
  const words = yield* Effect.fromResult(said(writer, text));
  const id = yield* newId;
  return writer.kind === "agent"
    ? ({ id, text: words, from: writer.agent } satisfies Waiting)
    : ({ id, text: words } satisfies Waiting);
});

/** Sends what waits for the agent, one at a time, until nothing does or one
 * can't go: that one stays, with those behind it to the same agent. */
const drain = Effect.fn(function* (key: string) {
  const store = yield* Store;
  for (;;) {
    // Whose agent it is, read again: one deleted meanwhile waits for no one.
    const owner = yield* store.owner(key);
    const next = owner && (yield* store.nextOut(owner));
    if (!owner || !next) return;
    const agent = yield* openConversation(owner.conversation);
    yield* agent.tell(next);
    yield* store.sent(owner.conversation.id, next.id);
  }
});

/** Sends what waits for the agent under `key`, in its own order: a message
 * that can't go shows why on that agent, with Try again. */
export const flush = Effect.fn(function* (key: string) {
  const roster = yield* Roster;
  yield* roster
    .inOrder(key, drain(key).pipe(Effect.andThen(roster.trouble(key, "undelivered", undefined))))
    .pipe(
      Effect.catch((failure) =>
        passing(failure) ? Effect.void : roster.trouble(key, "undelivered", problemOf(failure)),
      ),
    );
});
/** Sends what waits for the agent, for the run: whoever queued it goes on. */
export const flushSoon = (key: string) => Effect.asVoid(Quark.background(flush(key)));
/** Sends what waits on the conversation's budget, to each agent it's for. */
export const flushAll = Effect.fn(function* (conversation: string) {
  const keys = yield* (yield* Store).waitingToGo(conversation);
  yield* Effect.forEach(keys, flushSoon, { discard: true });
});

/** Refused while the project goes: deleting it would throw away what waits
 * for its agents, and stops the agent that would write. */
export const projectNotGoing = Effect.fn(function* (project: string) {
  if (yield* (yield* Roster).isGoing(project)) return yield* new ProjectDeleting();
});
/** Refused while the conversation, or its project, goes, as `projectNotGoing`. */
export const notGoing = Effect.fn(function* ({
  id,
  project,
}: Pick<Conversation, "id" | "project">) {
  if (yield* (yield* Roster).isGoing(id)) return yield* new ChatDeleting();
  yield* projectNotGoing(project);
});

/** Queues `writer`'s words for `to`'s agent and sends them, refused while its
 * chat or project goes, so the writer hears it rather than its words being
 * thrown away. */
export const deliver = Effect.fn(function* (to: Owner, writer: Writer, text: string) {
  const store = yield* Store;
  const message = yield* waiting(writer, text);
  yield* notGoing(to.conversation);
  const { held } = yield* store.queue(to.conversation.id, message);
  if (!held) yield* flushSoon(keyOf(to));
  return { message: message.id, held };
});
