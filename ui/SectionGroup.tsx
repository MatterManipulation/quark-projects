// A section of the sidebar: its projects under a quiet heading that folds,
// and its menu.
import { useCall } from "@matter/sdk/window";
import { ActionMenu, Button, ProblemNotice, Tooltip, useActionMenu, useRename } from "@matter/ui";
import { type ReactNode, useContext, useRef } from "react";
import type { Section } from "../src/model.js";
import { projectsService } from "../src/service.js";
import { needsYou, type Standing } from "../src/states.js";
import { AwayContext } from "./away.js";
import { MoreIcon } from "./icons.js";
import { renameEntries, useSigns } from "./menus.js";
import { Named } from "./parts.js";
import { StandingDot } from "./standing.js";

/** A named group of projects, under a quiet heading that folds it: folded, a
 * dot says when something inside needs the person. */
export function SectionGroup({
  section,
  first,
  last,
  folded,
  fold,
  landing,
  standing,
  children,
}: {
  section: Section;
  first: boolean;
  last: boolean;
  folded: boolean;
  fold(): void;
  /** A dragged project would land in it. */
  landing: boolean;
  /** How all it holds stands. */
  standing: Standing;
  children: ReactNode;
}) {
  const rename = useCall(projectsService.renameSection);
  const naming = useCall(projectsService.nameSection, { latest: true });
  const reorder = useCall(projectsService.moveSection);
  const head = useRef<HTMLButtonElement>(null);
  const renaming = useRename({
    name: section.name,
    label: "Section name",
    className: "projects-rename",
    focusBack: head,
    rename: (name) => void rename.run({ section: section.id, name }),
    nameByAgent: () => naming.run({ section: section.id }),
  });
  const away = useContext(AwayContext);
  const menu = useActionMenu({ disabled: rename.busy || reorder.busy || renaming.editing || away });
  const signs = useSigns();
  const move = (direction: "up" | "down") => () =>
    void reorder.run({ section: section.id, direction });
  return (
    <fieldset
      aria-label={section.name}
      className="projects-section"
      data-section={section.id}
      data-over={landing ? "" : undefined}
    >
      <div {...menu.target} data-menu={menu.open || undefined} className="projects-section-head">
        {renaming.field ?? (
          <button
            ref={head}
            type="button"
            className="projects-section-name"
            aria-expanded={!folded}
            onClick={fold}
          >
            <Named renaming={renaming}>{section.name}</Named>
            {folded && needsYou(standing) && standing !== "idle" && (
              <StandingDot standing={standing} />
            )}
          </button>
        )}
        {!away && (
          <>
            <Tooltip label={`Options for ${section.name}`}>
              <Button
                {...menu.button}
                className="projects-section-options"
                size="sm"
                icon={<MoreIcon />}
                active={menu.open}
                aria-label={`Options for ${section.name}`}
                aria-disabled={rename.busy || reorder.busy || undefined}
              />
            </Tooltip>
            <ActionMenu
              menu={menu}
              label={`Options for ${section.name}`}
              name={section.name}
              groups={signs([
                renameEntries(renaming, "section"),
                [
                  ...(first
                    ? []
                    : [{ label: "Move up", icon: "arrowUp" as const, onSelect: move("up") }]),
                  ...(last
                    ? []
                    : [{ label: "Move down", icon: "arrowDown" as const, onSelect: move("down") }]),
                ],
              ])}
            />
          </>
        )}
      </div>
      {(rename.problem ?? renaming.problem) && (
        <ProblemNotice
          className="projects-sidebar-problem"
          problem={rename.problem ?? renaming.problem}
        />
      )}
      {reorder.problem && (
        <ProblemNotice className="projects-sidebar-problem" problem={reorder.problem} />
      )}
      {/* Hidden, not gone: its projects keep what the person opened in them. */}
      <div hidden={folded}>{children}</div>
    </fieldset>
  );
}
