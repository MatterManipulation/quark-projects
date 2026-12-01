// Deleting for an agent: what the person is asked on Matter's card before
// anything goes, and the deletion itself, as the person's own hand does it.
import type { Confirmation } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { deleteChat } from "./chats.js";
import { ChatDeleting, ProjectDeleting } from "./errors.js";
import {
  type Chat,
  type ConversationRef,
  chatGoes,
  type Goes,
  type GoesRow,
  projectGoes,
} from "./model.js";
import { deleteProject } from "./projects.js";
import { Roster } from "./roster.js";
import { atWork } from "./states.js";
import { Store } from "./store.js";

/** The card, and what it asked about, which must be the same after the yes:
 * work that began or ended meanwhile (its `warn` row) changes nothing. */
const asked = (card: Confirmation, ids: Record<string, string>) => ({
  card,
  goes: { ...ids, title: card.title, rows: card.rows?.filter((row) => !row.warn) },
});
/** The card that asks the person before what `goes` names goes: `which`
 * rows first say which one it is, as names repeat. */
const card = ({ title, rows }: Goes, which: GoesRow[] = []): Confirmation => ({
  title,
  rows: [...which, ...rows],
  danger: true,
  confirmLabel: "Delete",
});

const MINUTE = 60_000;
/** When a chat started, as its card tells it from its project's others: to
 * the minute, or to the second when another of its name started in that minute. */
function started(
  chat: Pick<Chat, "name" | "at">,
  others: readonly Pick<Chat, "name" | "at">[],
): string {
  const minute = Math.floor(chat.at / MINUTE);
  const twin = others.some(
    (other) => other.name === chat.name && Math.floor(other.at / MINUTE) === minute,
  );
  return new Date(chat.at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: twin ? "medium" : "short",
  });
}

/** How each of `keys`' agents stands now, as the window sees it. */
const agentsOf = Effect.fn(function* (keys: readonly string[]) {
  const roster = yield* Roster;
  return Object.fromEntries(
    yield* Effect.forEach(keys, (key) => Effect.map(roster.seen(key), (seen) => [key, seen])),
  );
});

export const deletionRequest = Effect.fn(function* (ref: ConversationRef) {
  const store = yield* Store;
  const roster = yield* Roster;
  if ("project" in ref) {
    const project = yield* store.project(ref.project);
    if (yield* roster.isGoing(project.id)) return yield* new ProjectDeleting();
    const conversations = yield* store.conversationsOf(project.id);
    const working = atWork(conversations, yield* agentsOf(conversations.map((each) => each.key)));
    return asked(card(projectGoes(project, working)), { project: project.id });
  }
  const which = Effect.fn(function* (chat: Chat) {
    const others = (yield* store.conversationsOf(chat.project)).filter(
      (each) => each.kind === "chat" && each.id !== chat.id,
    );
    return [
      { label: "Project", value: (yield* store.project(chat.project)).name },
      { label: "Started", value: started(chat, others) },
    ];
  });
  const chat = yield* store.chat(ref.chat);
  if (yield* roster.isGoing(chat.id)) return yield* new ChatDeleting();
  const working = atWork([chat], yield* agentsOf([chat.key])).length > 0;
  return asked(card(chatGoes(chat, working), yield* which(chat)), { chat: chat.id });
});

/** Deletes what `ref` names, as the person's own hand does. */
export const deleteNamed = (ref: ConversationRef) =>
  "project" in ref ? deleteProject(ref.project) : deleteChat(ref.chat);
