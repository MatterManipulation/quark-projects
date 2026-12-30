import { useCall } from "@matter/sdk/window";
import {
  ActionMenu,
  Button,
  type MenuGroups,
  ProblemNotice,
  relativeTime,
  Tooltip,
  useActionMenu,
  useInHand,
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
import { type Dragged, PROJECT_DRAG } from "./dragging.js";
import { ChevronIcon, MoreIcon, PlusIcon } from "./icons.js";
import { useInTurn } from "./inTurn.js";
import { Line } from "./Line.js";
import { LookedContext } from "./looked.js";
import { chatGroups, renameEntries, useProjectMenu, useSigns } from "./menus.js";
import type { Shown } from "./ProjectsWindow.js";
import { Named, Pinned, type Renaming } from "./parts.js";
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
  const row = useRef<HTMLButtonElement>(null);
  const main = conversations.find((each) => each.id === project.conversation);
  const menu = useProjectMenu({
    project,
    main,
    sections,
    siblings,
    edit,
    remove,
    focusBack: row,
  });
  // In the hand every project shows its chats: the list is the way to each.
  const hand = useInHand();
  const hung = open || hand;
  // Kept while the person is in another project: the rail is as they left it.
  const [unfolded, setUnfolded] = useState(false);
  const chats = conversations.filter((each): each is Chat => each.kind === "chat");
  const { problems, ...acts } = useRailActs({ chats, live, shown, show });
  const looked = useContext(LookedContext);
  // Projects makes a project with its main conversation: without one, there is no row to draw.
  if (!main) return null;
  return (
    <section
      className="projects-group"
      aria-label={project.name}
      data-project={project.id}
      data-drop={line}
    >
      <ProjectRow
        row={row}
        renaming={menu.renaming}
        project={project}
        main={main}
        glance={
          hung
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
          start: () => startDrag({ id: project.id, section: project.section, moveTo: menu.moveTo }),
          end: endDrag,
        }}
        startChat={startChat}
        starting={starting}
        moving={menu.moving}
        groups={menu.groups}
      />
      {menu.below}
      {hung && (
        <Rail
          name={project.name}
          chats={chats}
          acts={acts}
          unfolded={unfolded}
          toggle={() => setUnfolded(!unfolded)}
        />
      )}
      {hung && problems}
    </section>
  );
}

/** A project's own row: its mark and name, which open it and drag it, and what it offers. */
function ProjectRow({
  row,
  renaming,
  project,
  main,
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
  main: Conversation;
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
  const hand = useInHand();
  if (hand)
    return (
      <div
        {...menu.target}
        data-menu={menu.open || undefined}
        className="projects-line-hold"
        data-project-line=""
      >
        {renaming.field ?? (
          <Line
            ref={row}
            mark={<AgentMark agentKey={main.key} />}
            title={<Named renaming={renaming}>{project.name}</Named>}
            who={main.name}
            glance={glance}
            current={current}
            onClick={() => show({ project: project.id })}
          />
        )}
        {!away && (
          <Button
            icon={<PlusIcon />}
            aria-label={`New chat in ${project.name}`}
            disabled={starting}
            onClick={() => startChat(project.id)}
          />
        )}
        <ActionMenu
          menu={menu}
          label={`Options for ${project.name}`}
          name={project.name}
          detail={main.name}
          groups={groups}
        />
      </div>
    );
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
          <AgentMark agentKey={main.key} />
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
export function useRailActs({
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

export function Rail({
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
  const hand = useInHand();
  if (chats.length === 0) return null;
  const { live, shown } = acts;
  const rail = railOf(chats);
  // At the desk the row the person is on stays in sight, however they got
  // there. In the hand the list is a page of its own, with no such row.
  const held = !hand && rail.archived.some((row) => row.chat.id === shown.chat);
  const archiveOpen = unfolded || held;
  const item = (place: Place) => (row: ChatRow) => (
    <ChatItem key={row.chat.id} row={row} place={place} acts={acts} project={name} />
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

function ChatItem({
  row: { chat },
  place,
  acts,
  project,
}: {
  row: ChatRow;
  place: Place;
  acts: RailActs;
  /** Its project's name. */
  project: string;
}) {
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
  const hand = useInHand();
  const label = `Options for chat ${chat.name}, started ${STARTED.format(chat.at)}`;
  const groups = useSigns()(
    chatGroups({
      renaming: renameEntries(renaming, "chat"),
      kept: chat.kept,
      archive: place === "rail" && archivable(agent),
      keep: acts.keep({ kind: "chat", id: chat.id }),
    }),
  );
  const problem = rename.problem ?? renaming.problem;
  const failed = problem && (
    <ProblemNotice className="projects-sidebar-problem" problem={problem} />
  );
  if (hand)
    return (
      <li data-row={chat.id}>
        <div {...menu.target} data-menu={menu.open || undefined} className="projects-line-hold">
          {renaming.field ?? (
            <Line
              ref={row}
              title={<Named renaming={renaming}>{chat.name}</Named>}
              pinned={chat.kept?.as === "pinned"}
              glance={glance}
              at={agent?.answer?.at ?? chat.at}
              now={acts.now}
              current={isShown(acts.shown, { chat: chat.id })}
              onClick={() => acts.show({ chat: chat.id })}
            />
          )}
          <ActionMenu menu={menu} label={label} name={chat.name} detail={project} groups={groups} />
        </div>
        {failed}
      </li>
    );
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
                    aria-label={label}
                  />
                </Tooltip>
              </div>
              <ActionMenu menu={menu} label={label} groups={groups} />
            </>
          )}
        </div>
      </div>
      {failed}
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
