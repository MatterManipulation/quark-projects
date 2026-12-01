// Dragging a project in the sidebar: what its row carries, and where it would
// land under the pointer.
import type { DragEvent } from "react";

/** The kind of drag a project's row starts: no file and no text, so nothing else takes it. */
export const PROJECT_DRAG = "application/x-projects-project";
/** The project being dragged, as its row started it: where it was, and its one way to move. */
export interface Dragged {
  id: string;
  section: string | null;
  moveTo(section: string | null, before: string | null): void;
}
/** Where a dragged project would land: its group, and before one of that group's or at its end. */
export interface Landing {
  section: string | null;
  before: string | null;
}

/** Where the project dragged from this sidebar would land under the pointer;
 * nowhere for any other drag, or where it already is. `order` is a group's
 * projects in the person's order. */
export function landingOf(
  event: DragEvent,
  dragged: Dragged | undefined,
  order: (section: string | null) => readonly string[],
): Landing | undefined {
  if (!dragged || !event.dataTransfer.types.includes(PROJECT_DRAG)) return undefined;
  const under = event.target as Element;
  const group = under.closest<HTMLElement>("[data-section]");
  if (!group) return undefined;
  const section = group.dataset.section || null;
  const ids = order(section);
  const on = under.closest<HTMLElement>("[data-project]");
  let before: string | null = null;
  if (on) {
    const id = on.dataset.project as string;
    const { top, height } = on.getBoundingClientRect();
    before = event.clientY < top + height / 2 ? id : (ids[ids.indexOf(id) + 1] ?? null);
  }
  if (dragged.section === section) {
    const at = ids.indexOf(dragged.id);
    if (before === dragged.id || before === (ids[at + 1] ?? null)) return undefined;
  }
  return { section, before };
}

/** Where the line shows by the project `id`, the `last` of its group, that a
 * dragged project would land. */
export function lineBy(
  landing: Landing | undefined,
  { id, section, last }: { id: string; section: string | null; last: boolean },
): "before" | "end" | undefined {
  if (landing?.section !== section) return undefined;
  if (landing.before === id) return "before";
  return landing.before === null && last ? "end" : undefined;
}
