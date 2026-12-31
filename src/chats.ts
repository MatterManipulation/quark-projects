import type { AgentForkPlace } from "@matter/sdk";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { flush, flushAll } from "./delivery.js";
import { AgentNotFound, ChatDeleting, ChatWorking, ProjectDeleting } from "./errors.js";
import { newId } from "./ids.js";
import { conversationDescriptor } from "./instructions.js";
import { fitted, type KeptAs, NAME_CHARS, type Railed } from "./model.js";
import { engineOf, mainName, openConversation, projectOf, retellAll, senderOf } from "./opening.js";
import { unmake } from "./projects.js";
import { Roster } from "./roster.js";
import { archivable } from "./states.js";
import { Store } from "./store.js";

/** A new chat in the project, on its main agent's engine as it runs now. The
 * window's is untitled, and an untitled one that isn't going is opened again
 * rather than another made; an agent's is made under `title`, so it never
 * takes a chat the person started. */
export const startChat = Effect.fn(function* (project: string, title?: string) {
  const store = yield* Store;
  const main = yield* store.conversation((yield* store.project(project)).conversation);
  const untitled = title === undefined ? yield* store.untitledChat(project) : undefined;
  if (untitled) return yield* store.chat(untitled);
  if (yield* (yield* Roster).isGoing(project)) return yield* new ProjectDeleting();
  const id = yield* newId;
  const key = `chat${id}`;
  const engine = yield* engineOf(main.key, main.engine);
  yield* store.createChat({ id, project, key, engine }, yield* Clock.currentTimeMillis);
  if (title !== undefined) yield* store.renameChat(id, title);
  yield* openConversation(yield* store.chat(id)).pipe(
    Effect.tapError(() => unmake(key, store.deleteChat(id))),
  );
  return yield* store.chat(id);
});

/** The person names a chat, and its agent's place takes the name. */
export const renameChat = Effect.fn(function* (id: string, title: string) {
  const store = yield* Store;
  yield* store.renameChat(id, title);
  yield* retellAll([yield* store.chat(id)]);
});

/** The person's fork of one of a project's agents: a chat of that project,
 * titled as a copy of where it was forked from, kept under a new key for
 * Matter to make the fork's agent; Projects opens it as it first needs it.
 * Refused for a project or chat that goes. */
export const forkChat = Effect.fn(function* (from: string) {
  const store = yield* Store;
  const owner = yield* store.owner(from);
  if (!owner) return yield* new AgentNotFound({ agent: "named" });
  const project = yield* store.project(projectOf(owner));
  if (yield* (yield* Roster).isGoing(project.id)) return yield* new ProjectDeleting();
  if (yield* (yield* Roster).isGoing(owner.conversation.id)) return yield* new ChatDeleting();
  const parent = owner.conversation.kind === "chat" ? owner.conversation.name : project.name;
  const id = yield* newId;
  const key = `chat${id}`;
  const made = owner.conversation.engine;
  yield* store.forkChat(
    { id, project: project.id, key, engine: yield* engineOf(from, made) },
    fitted(`Copy of ${parent}`, NAME_CHARS),
    yield* Clock.currentTimeMillis,
  );
  const chat = yield* store.chat(id);
  const { name, place } = conversationDescriptor(
    project,
    yield* mainName(project),
    chat,
    yield* senderOf({ kind: "conversation", conversation: chat }),
  );
  return { key, name, ...(place ? { place } : {}) } satisfies AgentForkPlace;
});

export const deleteChat = Effect.fn(function* (id: string) {
  const store = yield* Store;
  const roster = yield* Roster;
  const chat = yield* store.chat(id);
  yield* roster.whileGoing(
    id,
    new ChatDeleting(),
    Effect.uninterruptible(
      Effect.gen(function* () {
        yield* roster.remove([chat.key]);
        yield* store.deleteChat(id);
        yield* roster.forget(chat.key);
      }),
    ),
  );
});

/** The person's Continue: the conversation's budget is full again, and what waited goes. */
export const continueConversation = Effect.fn(function* (conversation: string) {
  yield* (yield* Store).continue(conversation);
  yield* flushAll(conversation);
});
/** Try again: opens the conversation's agent and sends what waits for it. */
export const retryConversation = Effect.fn(function* (id: string) {
  const conversation = yield* (yield* Store).conversation(id);
  yield* openConversation(conversation);
  yield* flush(conversation.key);
});

export const keep = Effect.fn(function* (item: Railed, as: KeptAs | null) {
  const store = yield* Store;
  if (as === "archived") {
    const seen = yield* (yield* Roster).seen((yield* store.chat(item.id)).key);
    if (!archivable(seen)) return yield* new ChatWorking();
  }
  yield* store.keep(item, as, yield* Clock.currentTimeMillis);
});
