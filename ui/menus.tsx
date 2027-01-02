// What a project and a chat offer: in their rows' menus, and in the hand,
// where a row has no button of its own, in their pages' "…" too.
import { useCall } from "@matter/sdk/window";
import {
  type MenuAction,
  type MenuEntry,
  type MenuGroups,
  ProblemNotice,
  useInHand,
  useRename,
} from "@matter/ui";
import { type ReactNode, type RefObject, useState } from "react";
import type { Conversation, Kept, KeptAs, Project, Section } from "../src/model.js";
import { projectsService } from "../src/service.js";
import { NameDialog } from "./dialogs.js";
import type { Renaming } from "./parts.js";

type Signed = Extract<MenuGroups[number][number], { icon: string }>;
type SignedGroups = readonly (readonly Signed[])[];

/** A menu's signs are the hand's: at the desk its rows are words alone. */
export function useSigns(): (groups: SignedGroups) => MenuGroups {
  const hand = useInHand();
  return (groups) =>
    hand ? groups : groups.map((group) => group.map(({ icon: _, ...entry }) => entry as MenuEntry));
}

/** Rename… and Generate name, `renaming`'s, for `what`. */
export const renameEntries = (
  { entries: [byHand, byAgent] }: Renaming,
  what: string,
  rename = byHand.onSelect,
): readonly Signed[] => [
  { ...byHand, label: `Rename ${what}…`, icon: "pencil", onSelect: rename },
  { ...byAgent, icon: "naming" },
];

/** A project's menu, what it asks and why its last act failed (`below`), and
 * its name's own field, for whoever draws its row. */
export function useProjectMenu({
  project,
  main,
  sections,
  siblings,
  edit,
  remove,
  focusBack,
  byDialog = false,
}: {
  project: Project;
  /** Its main conversation, whose name an edit keeps. */
  main: Conversation | undefined;
  sections: readonly Section[];
  /** Its group's projects, itself among them, in the person's order. */
  siblings: readonly string[];
  edit(project: string): void;
  /** Asks to delete a project. */
  remove(project: string): void;
  focusBack?: RefObject<HTMLElement | null>;
  /** It is renamed in a form of its own, where its name is no row's. */
  byDialog?: boolean;
}) {
  const signs = useSigns();
  const move = useCall(projectsService.moveProject);
  const editing = useCall(projectsService.editProject);
  const naming = useCall(projectsService.nameProject, { latest: true });
  const [asking, setAsking] = useState<"name" | "section">();
  const sectionName = sections.find((each) => each.id === project.section)?.name ?? null;
  // Its main agent's name and its section stay as they are now.
  const rename = (name: string) => {
    if (main)
      void editing.run({
        project: project.id,
        name,
        mainName: main.name,
        section: sectionName,
      });
  };
  const renaming = useRename({
    name: project.name,
    label: "Project name",
    className: "projects-rename",
    ...(focusBack ? { focusBack } : {}),
    rename,
    nameByAgent: () => naming.run({ project: project.id }),
  });
  const moveTo = (section: string | null, before: string | null) =>
    void move.run({ project: project.id, section, before });
  const at = siblings.indexOf(project.id);
  const steps: Signed[] = [
    ...(at > 0
      ? [
          {
            label: "Move up",
            icon: "arrowUp" as const,
            onSelect: () => moveTo(sectionName, siblings[at - 1] ?? null),
          },
        ]
      : []),
    ...(at < siblings.length - 1
      ? [
          {
            label: "Move down",
            icon: "arrowDown" as const,
            onSelect: () => moveTo(sectionName, siblings[at + 2] ?? null),
          },
        ]
      : []),
  ];
  const destinations: MenuAction[] = sections
    .filter((section) => section.id !== project.section)
    .map((section) => ({ label: section.name, onSelect: () => moveTo(section.name, null) }));
  const sectionActions: MenuAction[] = [
    { label: "New section…", onSelect: () => setAsking("section") },
    ...(project.section === null
      ? []
      : [{ label: "Remove from section", onSelect: () => moveTo(null, null) }]),
  ];
  const groups = signs([
    renameEntries(renaming, "project", byDialog ? () => setAsking("name") : undefined),
    [{ label: "Edit project…", icon: "sliders", onSelect: () => edit(project.id) }],
    [
      ...steps,
      {
        kind: "submenu",
        label: "Move to section",
        icon: "folder",
        groups: [destinations, sectionActions],
      },
    ],
    [
      {
        label: "Delete project…",
        icon: "delete",
        danger: true,
        onSelect: () => remove(project.id),
      },
    ],
  ]);
  const unnamed = editing.problem ?? renaming.problem;
  const below: ReactNode = (
    <>
      {asking === "section" && (
        <NameDialog
          title="New section"
          field="Section name"
          confirm="Create section"
          close={() => setAsking(undefined)}
          submit={(name) => moveTo(name, null)}
        />
      )}
      {asking === "name" && (
        <NameDialog
          title="Rename project"
          field="Project name"
          name={project.name}
          confirm="Rename"
          close={() => setAsking(undefined)}
          submit={rename}
        />
      )}
      {move.problem && (
        <ProblemNotice className="projects-sidebar-problem" problem={move.problem} />
      )}
      {unnamed && <ProblemNotice className="projects-sidebar-problem" problem={unnamed} />}
    </>
  );
  return { groups, below, renaming, moveTo, moving: move.busy };
}

/** A chat's menu. */
export function chatGroups({
  renaming,
  kept,
  archive,
  keep,
  last = [],
}: {
  /** Its two ways to a new name (`renameEntries`). */
  renaming: readonly Signed[];
  kept: Kept | undefined;
  /** It may be archived now. */
  archive: boolean;
  keep(as: KeptAs | null): void;
  /** What only its page offers, at the end. */
  last?: readonly Signed[];
}): SignedGroups {
  return [
    kept?.as === "archived"
      ? [{ label: "Unarchive", icon: "undo", onSelect: () => keep(null) }]
      : [
          kept?.as === "pinned"
            ? { label: "Unpin", icon: "unpin", onSelect: () => keep(null) }
            : { label: "Pin", icon: "pin", onSelect: () => keep("pinned") },
        ],
    renaming,
    [
      ...(archive
        ? [{ label: "Archive", icon: "folder" as const, onSelect: () => keep("archived") }]
        : []),
      ...last,
    ],
  ];
}
