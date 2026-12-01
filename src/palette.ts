import { Palette } from "@matter/sdk/backend";
import { views } from "../ui/views.js";

// What Matter's palette finds of Projects: its projects in the person's order,
// and, of each, what its rail shows (`railOf`), each opening where the window
// shows it; told to Matter again as that changes.

type PaletteEntry = Parameters<typeof Palette.publish>[0][number];

import type { Chat, Store } from "./model.js";
import { projectGroups, railOf } from "./rail.js";

/** The palette's entries, the first most wanted: each project, then what its
 * rail shows; the full search finds what the index leaves out. */
export function paletteOf(store: Store): PaletteEntry[] {
  // As the sidebar orders them.
  const projects = projectGroups(store).flatMap((group) => group.projects);
  const entries: PaletteEntry[] = [];
  entries.push(
    ...projects.map((project): PaletteEntry => {
      const section = store.sections.find((each) => each.id === project.section)?.name;
      const main = store.conversations.find((each) => each.id === project.conversation);
      // Found by its main agent's name and its section's too.
      const keywords = [main?.name, section].filter((word): word is string => !!word);
      return {
        id: `project:${project.id}`,
        title: project.name,
        kind: "Project",
        detail: project.folder,
        ...(keywords.length ? { keywords } : {}),
        target: Palette.open(views.projects, { project: project.id }),
      };
    }),
  );
  for (const project of projects) {
    const rail = railOf(
      store.conversations.filter(
        (each): each is Chat => each.kind === "chat" && each.project === project.id,
      ),
    );
    entries.push(...rail.rows.map(({ chat }) => entryOf(chat, project.name)));
  }
  return entries;
}

function entryOf(chat: Chat, project: string): PaletteEntry {
  return {
    id: `chat:${chat.id}`,
    title: chat.name,
    kind: "Chat",
    detail: project,
    target: Palette.open(views.projects, { chat: chat.id }),
  };
}
