// What the person's Quick answers model names a chat, a project or a section
// from, for Generate name: the kit's one rule names it (`Generate.nameFor`),
// and the window keeps the name with the thing's own rename.
import type { AgentEntry } from "@matter/sdk";
import { Generate } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { SectionGone } from "./errors.js";
import type { Conversation } from "./model.js";
import { openConversation } from "./opening.js";
import { Roster } from "./roster.js";
import { Store } from "./store.js";

/** What of each part the model reads. */
const PART_CODE_POINTS = 1_500;
const head = (text: string) => [...text].slice(0, PART_CODE_POINTS).join("");
const tail = (text: string) => [...text].slice(-PART_CODE_POINTS).join("");

/** A conversation as the model reads it: what the person first asked, and
 * its agent's latest answer. Its journal is read once its agent is open. */
const conversationWords = Effect.fn(function* (conversation: Conversation) {
  yield* openConversation(conversation);
  const entries: readonly AgentEntry[] =
    (yield* (yield* Roster).journal(conversation.key))?.entries ?? [];
  const asked = entries.find((entry) => entry.kind === "message" && entry.from.kind === "person");
  const answer = entries.findLast((entry) => entry.kind === "reply" && entry.parent === undefined);
  return [
    ...(asked?.kind === "message" ? [`It began with: ${head(asked.text)}`] : []),
    ...(answer?.kind === "reply" ? [`Its latest answer: ${tail(answer.text)}`] : []),
  ];
});

/** A name for a chat, from its conversation. */
export const nameChat = Effect.fn(function* (id: string) {
  const chat = yield* (yield* Store).chat(id);
  const words = yield* conversationWords(chat);
  return yield* Generate.nameFor({
    kind: "chat",
    from: words.length > 0 ? words.join("\n\n") : chat.name,
    purpose: "Name a chat",
  });
});

/** A name for a project, from its folder, its instructions and its main conversation. */
export const nameProject = Effect.fn(function* (id: string) {
  const store = yield* Store;
  const project = yield* store.project(id);
  const words = yield* conversationWords(yield* store.conversation(project.conversation));
  const folder = project.folder.split(/[\\/]/).filter(Boolean).at(-1) ?? project.folder;
  return yield* Generate.nameFor({
    kind: "project",
    from: [
      `Its folder: ${folder}`,
      ...(project.instructions === "" ? [] : [`Its instructions: ${head(project.instructions)}`]),
      ...words,
    ].join("\n\n"),
    purpose: "Name a project",
  });
});

/** A name for a section, from the names of the projects in it. */
export const nameSection = Effect.fn(function* (id: string) {
  const { sections, projects } = yield* (yield* Store).state.get;
  if (!sections.some((section) => section.id === id)) return yield* new SectionGone();
  const held = projects.filter((project) => project.section === id).map((each) => each.name);
  return yield* Generate.nameFor({
    kind: "group of projects",
    from: held.length > 0 ? `The projects in it: ${held.join(", ")}` : "No project yet",
    purpose: "Name a section",
  });
});
