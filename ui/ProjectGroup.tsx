import { useCall } from "@matter/sdk/window";
import {
  ActionMenu,
  Button,
  type MenuAction,
  type MenuEntry,
  type MenuGroups,
  ProblemNotice,
  relativeTime,
  Tooltip,
  useActionMenu,
  useNow,
  useRename,
} from "@matter/ui";
import { type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import type { Chat, Conversation, Kept, KeptAs, Project, Railed, Section } from "../src/model.js";
import { type ChatRow, railOf } from "../src/rail.js";
import { type LiveState, projectsService } from "../src/service.js";
import {
  archivable,
  asksPerson,
  conversationGlance,
  conversationStanding,
  type Glance,
  glanceOf,
} from "../src/states.js";
import { AgentMark } from "./AgentMark.js";
import { AwayContext } from "./away.js";
import { NewSectionDialog } from "./dialogs.js";
import { type Dragged, PROJECT_DRAG } from "./dragging.js";
import { ChevronIcon, MoreIcon, PinIcon, PlusIcon } from "./icons.js";
import { useInTurn } from "./inTurn.js";
import { LookedContext } from "./looked.js";
import type { Shown } from "./ProjectsWindow.js";
import { Named, type Renaming } from "./parts.js";
import { RowGlance, StandingDot } from "./standing.js";

/** Whether `row` is what the window shows. */
export const isShown = (shown: Shown, row: Shown) =>
  row.chat ? shown.chat === row.chat : !shown.chat && shown.project === row.project;

/** A project in the sidebar: one row, saying at its end how its main
 * conversation stands while its chats show under it, and how the whole
 * project stands while they don't; and only for the project the person is in, its rail
 * under it, the Archived line open as the person left it or while the window
 * shows one of what's under it. */
export function ProjectGroup({
  project,
  sections,
  siblings,
  conversations,
  live,
  shown,
  show,
  open,
  edit,
  remove,
  startChat,
  starting,
  line,
  startDrag,
  endDrag,
}: {
  project: Project;
  sections: readonly Section[];
  /** Its group's projects, itself among them, in the person's order. */
  siblings: readonly string[];
  /** Its main conversation and its chats. */
  conversations: readonly Conversation[];
  live: LiveState;
  shown: Shown;
  show(shown: Shown): void;
  open: boolean;
  edit(project: string): void;
  /** Asks to delete a project. */
  remove(project: string): void;
  startChat(project: string): void;
  starting: boolean;
  /** Where the line shows that a dragged project would land by it. */
  line: "before" | "end" | undefined;
  startDrag(dragged: Dragged): void;
  endDrag(): void;
}) {
  const move = useCall(projectsService.moveProject);
  const editing = useCall(projectsService.editProject);
  const naming = useCall(projectsService.nameProject, { latest: true });
  const row = useRef<HTMLButtonElement>(null);
  const main = conversations.find((each) => each.id === project.conversation);
  const renaming = useRename({
    name: project.name,
    label: "Project name",
    className: "projects-rename",
    focusBack: row,
    // Its main agent's name and its section stay as they are now.
    rename: (name) => {
      if (main)
        void editing.run({
          project: project.id,
          name,
          mainName: main.name,
          section: sections.find((each) => each.id === project.section)?.name ?? null,
        });
    },
    nameByAgent: () => naming.run({ project: project.id }),
  });
  // Kept while the person is in another project: the rail is as they left it.
  const [unfolded, setUnfolded] = useState(false);
  const chats = conversations.filter((each): each is Chat => each.kind === "chat");
  const { problems, ...acts } = useRailActs({ chats, live, shown, show });
  const looked = useContext(LookedContext);
  // Projects makes a project with its main conversation: without one, there is no row to draw.
  const [namingSection, setNamingSection] = useState(false);
  if (!main) return null;
  const moveTo = (section: string | null, before: string | null) =>
    void move.run({ project: project.id, section, before });
  return (
    <section
      className="projects-group"
      aria-label={project.name}
      data-project={project.id}
      data-drop={line}
    >
      <ProjectRow
        row={row}
        renaming={renaming}
        project={project}
        mainKey={main.key}
        glance={
          open
            ? conversationGlance(main, live.agents[main.key], looked[main.key])
            : glanceOf(
                conversations.map((each) =>
                  conversationGlance(each, live.agents[each.key], looked[each.key]),
                ),
              )
        }
        now={acts.now}
        current={isShown(shown, { project: project.id })}
        open={open}
        show={show}
        drag={{
          start: () => startDrag({ id: project.id, section: project.section, moveTo }),
          end: endDrag,
        }}
        startChat={startChat}
        starting={starting}
        moving={move.busy}
        groups={[
          [{ ...renaming.entries[0], label: "Rename project…" }, renaming.entries[1]],
          ...projectGroups({
            project,
            sections,
            siblings,
            edit,
            remove,
            moveTo,
            newSection: () => setNamingSection(true),
          }),
        ]}
      />
      {namingSection && (
        <NewSectionDialog
          close={() => {
            setNamingSection(false);
          }}
          submit={(name) => moveTo(name, null)}
        />
      )}
      {move.problem && (
        <ProblemNotice className="projects-sidebar-problem" problem={move.problem} />
      )}
      {(editing.problem ?? renaming.problem) && (
        <ProblemNotice
          className="projects-sidebar-problem"
          problem={editing.problem ?? renaming.problem}
        />
      )}
      {open && (
        <Rail
          name={project.name}
          chats={chats}
          acts={acts}
          unfolded={unfolded}
          toggle={() => setUnfolded(!unfolded)}
        />
      )}
      {open && problems}
    </section>
  );
}

/** A project's own row: its mark and name, which open it and drag it, and what it offers. */
function ProjectRow({
  row,
  renaming,
  project,
  mainKey,
  glance,
  now,
  current,
  open,
  show,
  drag,
  startChat,
  starting,
  moving,
  groups,
}: {
  project: Project;
  mainKey: string;
  glance: Glance;
  now: number;
  /** It is what the window shows. */
  current: boolean;
  open: boolean;
  show(shown: Shown): void;
  drag: { start(): void; end(): void };
  startChat(project: string): void;
  starting: boolean;
  /** Its last move is saving: it takes no other until then, by its menu or by hand. */
  moving: boolean;
  groups: MenuGroups;
  row: RefObject<HTMLButtonElement | null>;
  /** Its name, by hand or by the agent. */
  renaming: Renaming;
}) {
  const away = useContext(AwayContext);
  const menu = useActionMenu({ disabled: moving || renaming.editing || away });
  return (
    <div {...menu.target} data-menu={menu.open || undefined} className="projects-project">
      {renaming.field ?? (
        <button
          ref={row}
          type="button"
          className="projects-row"
          data-open={open || undefined}
          data-unseen={glance.kind === "done" || undefined}
          aria-current={current ? "page" : undefined}
          draggable={!moving && !away}
          onClick={() => show({ project: project.id })}
          onDragStart={(event) => {
            event.dataTransfer.setData(PROJECT_DRAG, project.id);
            event.dataTransfer.effectAllowed = "move";
            drag.start();
          }}
          onDragEnd={drag.end}
        >
          <AgentMark agentKey={mainKey} />
          <Named renaming={renaming}>{project.name}</Named>
          <RowGlance glance={glance} now={now} quiet={null} />
        </button>
      )}
      {!away && (
        <>
          <div className="projects-project-actions">
            <Tooltip label="New chat">
              <Button
                size="sm"
                icon={<PlusIcon />}
                aria-label={`New chat in ${project.name}`}
                disabled={starting}
                onClick={() => startChat(project.id)}
              />
            </Tooltip>
            <Tooltip label={`Options for ${project.name}`}>
              <Button
                {...menu.button}
                size="sm"
                icon={<MoreIcon />}
                aria-label={`Options for ${project.name}`}
                active={menu.open}
                aria-disabled={moving || undefined}
                aria-busy={moving || undefined}
              />
            </Tooltip>
          </div>
          <ActionMenu menu={menu} label={`Options for ${project.name}`} groups={groups} />
        </>
      )}
    </div>
  );
}

/** What a project's menu offers: its form, a step up or down its group where
 * there is one, and the other groups to move to. */
function projectGroups({
  project,
  sections,
  siblings,
  edit,
  remove,
  moveTo,
  newSection,
}: {
  project: Project;
  sections: readonly Section[];
  siblings: readonly string[];
  edit(project: string): void;
  remove(project: string): void;
  moveTo(section: string | null, before: string | null): void;
  newSection(): void;
}): readonly (readonly MenuEntry[])[] {
  const ownSection = sections.find((each) => each.id === project.section)?.name ?? null;
  const at = siblings.indexOf(project.id);
  const destinations: MenuAction[] = sections
    .filter((section) => section.id !== project.section)
    .map((section) => ({
      label: section.name,
      onSelect: () => moveTo(section.name, null),
    }));
  const sectionActions: MenuAction[] = [
    { label: "New section…", onSelect: newSection },
    ...(project.section === null
      ? []
      : [{ label: "Remove from section", onSelect: () => moveTo(null, null) }]),
  ];
  return [
    [{ label: "Edit project…", onSelect: () => edit(project.id) }],
    [
      ...(at > 0
        ? [{ label: "Move up", onSelect: () => moveTo(ownSection, siblings[at - 1] ?? null) }]
        : []),
      ...(at < siblings.length - 1
        ? [{ label: "Move down", onSelect: () => moveTo(ownSection, siblings[at + 2] ?? null) }]
        : []),
      { kind: "submenu", label: "Move to section", groups: [destinations, sectionActions] },
    ],
    [{ label: "Delete project…", danger: true, onSelect: () => remove(project.id) }],
  ];
}

/** What the rows of a rail act with, from the project that hangs it. */
interface RailActs {
  live: LiveState;
  shown: Shown;
  show(shown: Shown): void;
  now: number;

  keep(item: Railed): (as: KeptAs | null) => void;
  nest: RefObject<HTMLUListElement | null>;
  foldLine: RefObject<HTMLButtonElement | null>;
}

/** What a project's rail acts with, held by the project while the person is
 * elsewhere, so a run they started goes on; and why the last of each failed. */
function useRailActs({
  chats,
  live,
  shown,
  show,
}: {
  chats: readonly Chat[];
  live: LiveState;
  shown: Shown;
  show(shown: Shown): void;
}): RailActs & { problems: ReactNode } {
  // Each row's choice, in turn: one row's while another's saves isn't dropped.
  const keeping = useInTurn(useCall(projectsService.keep));
  const now = useNow();
  const { nest, foldLine, setMoved } = useFollowMoved(chats);
  const keep = (item: Railed) => (as: KeptAs | null) => {
    const moved = { id: item.id, as };
    setMoved(moved);
    void keeping.run({ item, as }).then((done) => {
      // Unmoved, the keyboard has no row to follow; one moved since keeps its own.
      if (!done.ok) setMoved((now) => (now === moved ? undefined : now));
    });
  };
  const problems = (
    <>
      {keeping.problem && (
        <ProblemNotice className="projects-sidebar-problem" problem={keeping.problem} />
      )}
    </>
  );
  return { live, shown, show, now, keep, nest, foldLine, problems };
}

function useFollowMoved(rows: readonly { id: string; kept?: Kept | undefined }[]) {
  const nest = useRef<HTMLUListElement>(null);
  const foldLine = useRef<HTMLButtonElement>(null);
  const [moved, setMoved] = useState<{ id: string; as: KeptAs | null }>();
  const landed =
    moved !== undefined &&
    rows.some((each) => each.id === moved.id && each.kept?.as === (moved.as ?? undefined));
  useEffect(() => {
    if (!moved || !landed) return;
    setMoved(undefined);
    if (document.activeElement !== document.body) return;
    const row = nest.current?.querySelector<HTMLElement>(
      `[data-row="${moved.id}"] [aria-haspopup="menu"]`,
    );
    (row ?? foldLine.current)?.focus();
  }, [moved, landed]);
  return { nest, foldLine, setMoved };
}

function Rail({
  name,
  chats,
  acts,
  unfolded,
  toggle,
}: {
  /** The project's. */
  name: string;
  chats: readonly Chat[];
  acts: RailActs;
  unfolded: boolean;
  toggle(): void;
}) {
  if (chats.length === 0) return null;
  const { live, shown } = acts;
  const rail = railOf(chats);
  // The row the person is on stays in sight, however they got there.
  const held = rail.archived.some((row) => row.chat.id === shown.chat);
  const archiveOpen = unfolded || held;
  const item = (place: Place) => (row: ChatRow) => (
    <ChatItem key={row.chat.id} row={row} place={place} acts={acts} />
  );
  return (
    <ul ref={acts.nest} className="projects-nest" aria-label={`Chats of ${name}`}>
      {/* One keyed list, so a row that moves keeps its element where React can. */}
      {[
        ...rail.rows.map(item("rail")),
        ...(rail.archived.length > 0
          ? [
              <li key="archived">
                <ArchivedLine
                  ref={acts.foldLine}
                  rows={rail.archived}
                  open={archiveOpen}
                  held={held}
                  live={live}
                  toggle={toggle}
                />
              </li>,
            ]
          : []),
        ...(archiveOpen ? rail.archived.map(item("fold")) : []),
      ]}
    </ul>
  );
}

/** Where a row hangs: on the rail, or under the Archived line. */
type Place = "rail" | "fold";

/** The line that folds archived chats, counting them, and folded says when
 * one asks for the person. A failure there is no news: the person filed it
 * away, and its own row says so once unfolded. */
function ArchivedLine({
  ref,
  rows,
  open,
  held,
  live,
  toggle,
}: {
  ref: RefObject<HTMLButtonElement | null>;
  rows: readonly ChatRow[];
  open: boolean;
  /** Held open by the row the person is on: it can't close over it. */
  held: boolean;
  live: LiveState;
  toggle(): void;
}) {
  const asks = rows
    .map((row) => conversationStanding(row.chat, live.agents[row.chat.key]))
    .find(asksPerson);
  return (
    <button
      ref={ref}
      type="button"
      className="projects-fold-line"
      aria-expanded={open}
      disabled={held}
      onClick={toggle}
    >
      <ChevronIcon open={open} />
      Archived {rows.length}
      {!open && asks && asks !== "idle" && <StandingDot standing={asks} />}
    </button>
  );
}

function ChatItem({ row: { chat }, place, acts }: { row: ChatRow; place: Place; acts: RailActs }) {
  const agent = acts.live.agents[chat.key];
  const glance = conversationGlance(chat, agent, useContext(LookedContext)[chat.key]);
  const rename = useCall(projectsService.renameChat);
  const naming = useCall(projectsService.nameChat, { latest: true });
  const row = useRef<HTMLButtonElement>(null);
  const renaming = useRename({
    name: chat.name,
    label: "Chat title",
    className: "projects-rename",
    focusBack: row,
    rename: (title) => void rename.run({ chat: chat.id, title }),
    nameByAgent: () => naming.run({ chat: chat.id }),
  });
  const away = useContext(AwayContext);
  const menu = useActionMenu({ disabled: renaming.editing || away });
  return (
    <li data-row={chat.id}>
      <div className="projects-row-line">
        <div {...menu.target} data-menu={menu.open || undefined} className="projects-row-hold">
          {renaming.field ?? (
            <button
              ref={row}
              type="button"
              className="projects-row"
              data-unseen={glance.kind === "done" || undefined}
              aria-current={isShown(acts.shown, { chat: chat.id }) ? "page" : undefined}
              onClick={() => acts.show({ chat: chat.id })}
            >
              <Named renaming={renaming}>{chat.name}</Named>
              {chat.kept?.as === "pinned" && <Pinned />}
              <RowGlance
                glance={glance}
                now={acts.now}
                quiet={<Answered at={agent?.answer?.at} now={acts.now} />}
              />
            </button>
          )}
          {!away && (
            <>
              <div className="projects-row-menu">
                <Tooltip label={`Options for ${chat.name}`}>
                  <Button
                    {...menu.button}
                    size="sm"
                    icon={<MoreIcon />}
                    active={menu.open}
                    aria-label={`Options for chat ${chat.name}, started ${STARTED.format(chat.at)}`}
                  />
                </Tooltip>
              </div>
              <ActionMenu
                menu={menu}
                label={`Options for chat ${chat.name}, started ${STARTED.format(chat.at)}`}
                groups={chatGroups({
                  renaming: renaming.entries,
                  kept: chat.kept,
                  archive: place === "rail" && archivable(agent),
                  keep: acts.keep({ kind: "chat", id: chat.id }),
                })}
              />
            </>
          )}
        </div>
      </div>
      {(rename.problem ?? renaming.problem) && (
        <ProblemNotice
          className="projects-sidebar-problem"
          problem={rename.problem ?? renaming.problem}
        />
      )}
    </li>
  );
}

/** When a chat at rest last answered, which only its row in hand says. */
function Answered({ at, now }: { at: number | undefined; now: number }) {
  if (at === undefined) return null;
  return (
    <time className="projects-row-meta projects-row-in-hand" dateTime={new Date(at).toISOString()}>
      {relativeTime(at, now)}
    </time>
  );
}

const STARTED = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function chatGroups({
  renaming,
  kept,
  archive,
  keep,
}: {
  renaming: readonly MenuAction[];
  kept: Kept | undefined;
  archive: boolean;
  keep(as: KeptAs | null): void;
}): MenuGroups {
  return [
    kept?.as === "archived"
      ? [{ label: "Unarchive", onSelect: () => keep(null) }]
      : [
          kept?.as === "pinned"
            ? { label: "Unpin", onSelect: () => keep(null) }
            : { label: "Pin", onSelect: () => keep("pinned") },
        ],
    renaming.map((entry, at) => (at === 0 ? { ...entry, label: "Rename chat…" } : entry)),
    archive ? [{ label: "Archive", onSelect: () => keep("archived") }] : [],
  ];
}
/** Said of a pinned row, quietly, beside its title. */
const Pinned = () => (
  <span className="projects-row-pin" role="img" aria-label="Pinned">
    <PinIcon />
  </span>
);
