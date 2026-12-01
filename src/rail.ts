// Projects in the person's order and each project's pinned, active and archived chats.
import type { Chat, Project, Store } from "./model.js";

/** The projects as the person orders them, in their groups: those in no
 * section, then each section's, in the sections' order; within each, by
 * position. The sidebar draws these and the palette lists them so. */
export function projectGroups(
  store: Pick<Store, "projects" | "sections">,
): { readonly section: string | null; readonly projects: readonly Project[] }[] {
  const ordered = [...store.projects].sort((a, b) => a.position - b.position);
  return [null, ...store.sections.map((section) => section.id)].map((section) => ({
    section,
    projects: ordered.filter((project) => project.section === section),
  }));
}

export interface ChatRow {
  kind: "chat";
  chat: Chat;
}
export interface Rail {
  rows: ChatRow[];
  archived: ChatRow[];
}

export function railOf(chats: readonly Chat[]): Rail {
  const pinned = chats
    .filter((chat) => chat.kept?.as === "pinned")
    .sort((a, b) => (a.kept?.at ?? 0) - (b.kept?.at ?? 0));
  const active = chats.filter((chat) => !chat.kept).sort((a, b) => b.at - a.at);
  const archived = chats
    .filter((chat) => chat.kept?.as === "archived")
    .sort((a, b) => (b.kept?.at ?? 0) - (a.kept?.at ?? 0));
  const row = (chat: Chat): ChatRow => ({ kind: "chat", chat });
  return { rows: [...pinned, ...active].map(row), archived: archived.map(row) };
}
