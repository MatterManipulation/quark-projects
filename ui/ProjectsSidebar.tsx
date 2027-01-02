import type { CodedFailure } from "@matter/sdk";
import type { Everywhere, Read } from "@matter/sdk/window";
import {
  OnEach,
  useComputer,
  useEverywhere,
  useLive,
  useNavigate,
  useRead,
  useUnreached,
} from "@matter/sdk/window";
import {
  Button,
  ListState,
  ProblemNotice,
  SearchField,
  Tooltip,
  useInHand,
  useSidebar,
  WindowDock,
} from "@matter/ui";
import {
  type DragEvent,
  memo,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useState,
} from "react";
import type { Chat, Project, Store } from "../src/model.js";
import { projectGroups, railOf } from "../src/rail.js";
import { matchParts } from "../src/search.js";
import { type Found, type LiveState, projectsService } from "../src/service.js";
import { projectStanding } from "../src/states.js";
import { DeleteAsk, EditAsk } from "./asks.js";
import { AwayContext } from "./away.js";
import { type Dragged, type Landing, landingOf, lineBy, PROJECT_DRAG } from "./dragging.js";
import { NewChatIcon, NewProjectIcon, PlusIcon } from "./icons.js";
import { LookedContext, useLooked } from "./looked.js";
import { useNewChat } from "./newChat.js";
import { isShown, ProjectGroup } from "./ProjectGroup.js";
import { type Shown, WHAT_A_PROJECT_IS } from "./ProjectsWindow.js";
import { SectionGroup } from "./SectionGroup.js";
import type { views } from "./views.js";

/** The sidebar: its head (Find, New project, a new chat in the project the
 * person is in), then the projects of every computer that runs Projects
 * here, each computer's in a block of its own (OnEach: in the page's order
 * of computers, keyed by computer, named as it names them). Find looks on
 * every computer that answers; New project and the head's New chat are the
 * window's own computer's, off while its run has no entry or isn't reached;
 * each named computer's heading makes a project on it. What the window
 * keeps of its own computer (the place it shows, the project the person is
 * in) only its own computer's block takes. */
export const ProjectsSidebar = memo(function ProjectsSidebar({
  shown,
  open,
  create,
}: {
  shown: Shown;
  /** The project the person is in. */
  open: string | undefined;
  create(): void;
}) {
  const [query, setQuery] = useFind(shown);
  const everywhere = useEverywhere(projectsService.state);
  const unreached = useUnreached();
  const isAway = ({ on }: { on: string }) => unreached.some((each) => each.on === on);
  // The head's acts need the window's own computer: off while its run has no
  // entry, or while it isn't reached (Matter's line above says so).
  const reached = useComputer()?.reached !== false;
  const here = reached && everywhere.some((computer) => computer.own);
  // The head's acts are the window's own computer's.
  const { picked } = useSidebar();
  const navigate = useNavigate<typeof views>();
  // Made, the chat opens, and only then does a drawer go: a refusal is said
  // where the press was, in sight.
  const newChat = useNewChat((place) => {
    picked();
    navigate("projects", place);
  });
  const own = { shown, open, newChat };
  // The one project dragging, a block's with a section: its No section target
  // shows on its computer's name line, or over the head while none is named.
  const [carried, setCarried] = useState<Carried>();
  const carry = (on: string) => (now: Omit<Carried, "on"> | undefined) =>
    setCarried((was) => (now ? { ...now, on } : was?.on === on ? undefined : was));
  const closed = useClosedAsks(everywhere.filter((each) => each.own || !isAway(each)));
  const hand = useInHand();
  // In the hand a computer with nothing in it is listed only for its New
  // project: the window's own has the bar's, one away none.
  const listed = hand
    ? everywhere.filter((each) => !holdsNone(each) || !(each.own || isAway(each)))
    : everywhere;
  // There is no project anywhere, as every computer answered.
  const none = hand && !unreached.length && everywhere.every(holdsNone);
  return (
    <nav className="projects-sidebar" aria-label="Projects">
      {hand ? (
        <ListBar
          query={query}
          setQuery={setQuery}
          create={here ? create : undefined}
          first={none}
        />
      ) : (
        <FindRow
          query={query}
          setQuery={setQuery}
          create={here ? create : undefined}
          startChat={
            open === undefined ? undefined : here ? () => newChat.start(open, "head") : null
          }
          starting={newChat.busy}
        >
          {carried && !carried.named && <NoSection carried={carried} />}
        </FindRow>
      )}
      {none && <p className="projects-none">{WHAT_A_PROJECT_IS}</p>}
      {newChat.from === "head" && newChat.problem && (
        <ProblemNotice className="projects-sidebar-problem" problem={newChat.problem} />
      )}
      {closed.names.map((name) => (
        <ProblemNotice
          key={name}
          className="projects-sidebar-problem"
          problem={{ message: `${name} went away: what it was asking is closed.` }}
        />
      ))}
      <OnEach
        of={listed}
        beside={(computer) => (
          <>
            {carried?.on === computer.on && <NoSection carried={carried} beside />}
            {!isAway(computer) && (
              <NewProjectOn name={computer.name} {...(computer.own && { create })} />
            )}
          </>
        )}
      >
        {(computer) => (
          <Suspense fallback={computer.named && isAway(computer) ? null : waiting}>
            <ProjectsBlock
              away={computer.named && isAway(computer)}
              asking={(asks) => closed.asking(computer.on, computer.name, asks)}
              carry={carry(computer.on)}
              named={computer.named}
              {...(computer.named ? { computer: computer.name } : {})}
              {...(computer.own ? { window: own } : {})}
              query={query}
            />
          </Suspense>
        )}
      </OnEach>
    </nav>
  );
});

/** A computer's heading's New project, on it: the window's own computer's is
 * the head's (`create`); another's opens there asking for one, as Matter's
 * palette does. */
function NewProjectOn({ name, create }: { name: string; create?: () => void }) {
  const navigate = useNavigate<typeof views>();
  const { picked } = useSidebar();
  const there = () => {
    picked();
    navigate("projects", { new: true });
  };
  return (
    <Tooltip label={`New project on ${name}`}>
      <Button size="xs" icon={<PlusIcon size={12} />} onClick={create ?? there} />
    </Tooltip>
  );
}

/** What a block says while its live state is read, as OnEach says it of its projects. */
const waiting = (
  <ListState tone="loading" role="status">
    Loading…
  </ListState>
);

/** A project of a block dragging, while it has a section to come out of:
 * whose computer (`on`), whether that computer is named, whether the block
 * has it over its own projects with none, and what takes it out of any,
 * ending the drag. */
interface Carried {
  on: string;
  /** Its computer's name is drawn: the target goes at its end, else over the head. */
  named: boolean;
  over: boolean;
  drop(): void;
}

/** One computer's projects, read and acted on there: its sections, rows,
 * their menus and dialogs, its search's results. Every act here is made of
 * the hooks drawn in it, so on another computer's block they act there. Only
 * the block of the window's own computer gets `window`: the place it shows
 * and the project the person is in. */
/** What the window's own computer's block takes of the window: the place it
 * shows, the project the person is in, and the head's New chat, which its
 * rows' share, one at a time. */
interface Own {
  shown: Shown;
  open: string | undefined;
  newChat: ReturnType<typeof useNewChat>;
}

function ProjectsBlock({
  away,
  asking,
  carry,
  named,
  computer,
  window: own,
  query,
}: {
  /** Its computer isn't reached: what is drawn is its last read, quiet and
   * only opening and folding, and Find doesn't look there. */
  away: boolean;
  /** Says whether one of its asks (a project's form, a delete) is open. */
  asking(open: boolean): void;
  /** Says which of its projects drags with a section to come out of, for
   * its No section target, which the sidebar draws. */
  carry(carried: Omit<Carried, "on"> | undefined): void;
  /** The list names its computers (OnEach's word). */
  named: boolean;
  /** Its computer's name while computers are named: its asks say it. */
  computer?: string;
  window?: Own;
  query: string;
}) {
  const store = useLive(projectsService.state);
  const live = useLive(projectsService.live);
  const shown: Shown = own?.shown ?? {};
  const open = own?.open;
  // Every place picked here says so, which puts a drawer over the page away.
  const { picked } = useSidebar();
  const navigate = useNavigate<typeof views>();
  const show = (place: Shown) => {
    picked();
    navigate("projects", place);
  };
  // Made, the chat opens and a drawer goes; refused, it says why here. The
  // window's own computer's rows share the head's, one at a time.
  const local = useNewChat((place) => {
    picked();
    navigate("projects", place);
  });
  const newChat = own?.newChat ?? local;
  const startChat = (project: string) => newChat.start(project, "block");
  // The project whose form is open, and the one asked about deleting, from its row's menu.
  const [editing, setEditing] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const asks = editing !== undefined || deleting !== undefined;
  // Another computer's ask closes as it goes away, which the sidebar says.
  if (away && !own && asks) {
    setEditing(undefined);
    setDeleting(undefined);
  }
  const tell = useEffectEvent(asking);
  useEffect(() => tell(asks), [asks]);
  // Drawn no more (its computer read anew), it asks nothing: going away is
  // heard by the sidebar before this.
  useEffect(() => () => tell(false), []);
  const looked = useLooked(live.agents);
  const needle = query.trim().toLocaleLowerCase();
  // What was said that holds the search, as the search answers.
  const words = query.trim();
  const found = useRead(projectsService.search, words && !away ? { query: words } : undefined);
  const { folded, fold } = useFolds(
    shown,
    store.projects.find((each) => each.id === open),
  );
  const groups = projectGroups(store);
  const inGroup = (section: string | null) =>
    groups.find((group) => group.section === section)?.projects ?? [];
  const drag = useProjectDrag(store, (section) => inGroup(section).map((project) => project.id));
  // A project of this block with a section drags: its target out of any shows,
  // lit while the block has it over its projects with none.
  const out = !away && drag.dragged?.section != null ? drag.dragged : undefined;
  const overNone = drag.landing?.section === null;
  const tellCarry = useEffectEvent(carry);
  const endDrag = drag.end;
  useEffect(() => {
    tellCarry(
      out
        ? {
            named,
            over: overNone,
            drop: () => {
              out.moveTo(null, null);
              endDrag();
            },
          }
        : undefined,
    );
  }, [out, named, overNone, endDrag]);
  useEffect(() => () => tellCarry(undefined), []);
  // Its live state not there yet reads as its projects still being read.
  if (!live.ready) return away ? null : waiting;
  return (
    <div className="projects-block-of" data-away={away || undefined} {...(!away && drag.handlers)}>
      {newChat.from === "block" && newChat.problem && (
        <ProblemNotice className="projects-sidebar-problem" problem={newChat.problem} />
      )}
      {needle ? (
        !away && (
          <Results
            store={store}
            needle={needle}
            found={found}
            shown={shown}
            show={show}
            named={named}
          />
        )
      ) : (
        <AwayContext value={away}>
          <LookedContext value={looked}>
            <Groups
              store={store}
              live={live}
              inGroup={inGroup}
              folded={folded}
              fold={fold}
              landing={drag.landing}
              group={(project, index, siblings) => (
                <ProjectGroup
                  key={project.id}
                  project={project}
                  sections={store.sections}
                  siblings={siblings.map((each) => each.id)}
                  conversations={store.conversations.filter((each) => each.project === project.id)}
                  live={live}
                  shown={shown}
                  show={show}
                  open={project.id === open}
                  edit={setEditing}
                  remove={setDeleting}
                  startChat={startChat}
                  starting={newChat.busy}
                  line={lineBy(drag.landing, {
                    id: project.id,
                    section: project.section,
                    last: index === siblings.length - 1,
                  })}
                  startDrag={drag.start}
                  endDrag={drag.end}
                />
              )}
            />
          </LookedContext>
        </AwayContext>
      )}
      <EditAsk store={store} editing={editing} close={() => setEditing(undefined)} />
      <DeleteAsk
        {...(computer ? { computer } : {})}
        store={store}
        live={live}
        deleting={deleting}
        close={() => setDeleting(undefined)}
      />
    </div>
  );
}

/** The computers with an ask open in their block, and those that went away
 * while it was, no longer among `everywhere`: their asks closed, and the
 * sidebar says so until the computer is back. */
function useClosedAsks(everywhere: readonly Everywhere<Store>[]) {
  const [open, setOpen] = useState<ReadonlyMap<string, string>>(new Map());
  const [gone, setGone] = useState<readonly { on: string; name: string }[]>([]);
  const went = [...open].filter(([on]) => !everywhere.some((each) => each.on === on));
  if (went.length) {
    setOpen(new Map([...open].filter(([on]) => !went.some(([away]) => away === on))));
    setGone([...gone, ...went.map(([on, name]) => ({ on, name }))]);
  }
  const back = gone.filter(({ on }) => everywhere.some((each) => each.on === on));
  if (back.length) setGone(gone.filter((each) => !back.includes(each)));
  const asking = useCallback((on: string, name: string, asks: boolean) => {
    setOpen((now) => {
      if (asks === now.has(on)) return now;
      const next = new Map(now);
      if (asks) next.set(on, name);
      else next.delete(on);
      return next;
    });
  }, []);
  return { names: gone.map(({ name }) => name), asking };
}

/** The sidebar's head, as T3 Code's: a quiet Find, then New project and a new
 * chat in the project the person is in, as small icons, both the window's
 * own computer's: off while it is away (`create` none, `startChat` null),
 * saying so. A dragged project's No section target shows over it (`children`). */
function FindRow({
  children,
  query,
  setQuery,
  create,
  startChat,
  starting,
}: {
  children?: ReactNode;
  query: string;
  setQuery(query: string): void;
  create: (() => void) | undefined;
  /** A new chat in the project the person is in; none while they are in none,
   * null while the window's computer is away. */
  startChat: (() => void) | null | undefined;
  starting: boolean;
}) {
  // Why its acts are off: the window's own computer, by its name, is away.
  const away = useAwayWords();
  return (
    <div className="projects-find">
      <SearchField
        variant="quiet"
        className="projects-search"
        label="Find"
        maxLength={200}
        value={query}
        onValue={setQuery}
      />
      <Tooltip label={create ? "New project" : `New project, ${away}`}>
        <Button
          icon={<NewProjectIcon />}
          aria-label="New project"
          disabled={!create}
          onClick={create}
        />
      </Tooltip>
      {startChat !== undefined && (
        <Tooltip label={startChat ? "New chat" : `New chat, ${away}`}>
          <Button
            icon={<NewChatIcon />}
            aria-label="New chat"
            disabled={!startChat || starting}
            onClick={startChat ?? undefined}
          />
        </Tooltip>
      )}
      {children}
    </div>
  );
}

/** The list's bar in the hand: Find, and New project, the page's next step
 * only while there is none (`first`). */
function ListBar({
  query,
  setQuery,
  create,
  first,
}: {
  query: string;
  setQuery(query: string): void;
  /** None while the window's own computer is away. */
  create: (() => void) | undefined;
  first: boolean;
}) {
  const away = useAwayWords();
  return (
    <WindowDock
      label="Projects"
      lead={{
        label: "New project",
        icon: "folderAdd",
        disabled: create ? false : `Works ${away}`,
        onSelect: () => create?.(),
        ...(first ? {} : { quiet: true }),
      }}
    >
      <SearchField
        label="Find"
        placeholder="Search projects"
        maxLength={200}
        value={query}
        onValue={setQuery}
      />
    </WindowDock>
  );
}

/** When what the window's own computer does works again: once it, by its name, is back. */
const useAwayWords = () => `once ${useComputer()?.name ?? "this window's computer"} is back`;

/** A computer's projects, read, are none. */
const holdsNone = ({ read }: Everywhere<Store>) =>
  read.state === "ready" && read.value.projects.length === 0;

/** Where a dragged project goes to be in no section: over a line above the
 * rows (the sidebar's head, or at the end of its computer's name, `beside`),
 * so appearing moves nothing under the pointer. It takes the drop itself,
 * being outside its block, and moves the project on its computer. */
function NoSection({ carried, beside = false }: { carried: Carried; beside?: boolean }) {
  const [hovered, setHovered] = useState(false);
  const ours = (event: DragEvent) => event.dataTransfer.types.includes(PROJECT_DRAG);
  const handlers = {
    onDragOver: (event: DragEvent) => {
      if (!ours(event)) return;
      event.preventDefault();
      setHovered(true);
    },
    onDragLeave: () => setHovered(false),
    onDrop: (event: DragEvent) => {
      if (!ours(event)) return;
      event.preventDefault();
      setHovered(false);
      carried.drop();
    },
  };
  return (
    <div
      className="projects-no-section"
      data-section=""
      data-beside={beside ? "" : undefined}
      data-over={carried.over || hovered ? "" : undefined}
      {...handlers}
    >
      No section
    </div>
  );
}

/** The projects with no section, then each section's under its heading. */
function Groups({
  store,
  live,
  inGroup,
  folded,
  fold,
  landing,
  group,
}: {
  store: Store;
  live: LiveState;
  /** A group's projects, in the person's order. */
  inGroup(section: string | null): readonly Project[];
  folded: ReadonlySet<string>;
  fold(section: string): void;
  landing: Landing | undefined;
  group(project: Project, index: number, siblings: readonly Project[]): ReactNode;
}) {
  return (
    <>
      <div
        className="projects-loose"
        data-section=""
        data-over={landing?.section === null ? "" : undefined}
      >
        {inGroup(null).map(group)}
      </div>
      {store.sections.map((section, index) => {
        const inside = inGroup(section.id);
        const holds = (each: { project: string }) =>
          inside.some((project) => project.id === each.project);
        return (
          <SectionGroup
            key={section.id}
            section={section}
            first={index === 0}
            last={index === store.sections.length - 1}
            folded={folded.has(section.id)}
            fold={() => fold(section.id)}
            landing={landing?.section === section.id}
            standing={projectStanding(store.conversations.filter(holds), live.agents)}
          >
            {inside.map(group)}
          </SectionGroup>
        );
      })}
    </>
  );
}

/** What Find holds: the person's words, or those the window was opened to
 * find, Matter's palette's, with the person's own search after them. */
function useFind(shown: Shown) {
  const [query, setQuery] = useState(shown.find ?? "");
  const [asked, setAsked] = useState(shown.find);
  if (shown.find !== asked) {
    setAsked(shown.find);
    if (shown.find) setQuery(shown.find);
  }
  return [query, setQuery] as const;
}

/** The sections the person folded. Going anywhere in a project shows it: the
 * section that holds it opens, and may fold again. Only going: a project
 * moved into a folded section leaves it folded. */
function useFolds(shown: Shown, open: Project | undefined) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const fold = (section: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  const place = shown.chat ?? shown.project;
  const [wentTo, setWentTo] = useState(place);
  if (place !== wentTo) {
    setWentTo(place);
    if (open?.section && folded.has(open.section)) fold(open.section);
  }
  return { folded, fold };
}

/** A project dragged from this sidebar, while it is where it was when the
 * drag began, and where it would land; the sidebar's handlers for it. */
function useProjectDrag(store: Store, order: (section: string | null) => readonly string[]) {
  const [started, setStarted] = useState<Dragged>();
  const [landing, setLanding] = useState<Landing>();
  const dragged = store.projects.some(
    (project) => project.id === started?.id && project.section === started.section,
  )
    ? started
    : undefined;
  // Stable, so what a block hands the sidebar for its No section target stays.
  const end = useCallback(() => {
    setStarted(undefined);
    setLanding(undefined);
  }, []);
  // Moved away by another window: its row went, and with it the end of this drag.
  if (started && !dragged) end();
  const handlers = {
    onDragOver: (event: DragEvent) => {
      const at = landingOf(event, dragged, order);
      if (at) event.preventDefault();
      if (at?.section !== landing?.section || at?.before !== landing?.before) setLanding(at);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setLanding(undefined);
    },
    onDrop: (event: DragEvent) => {
      const at = landingOf(event, dragged, order);
      if (!at || !dragged) return;
      event.preventDefault();
      const name = store.sections.find((each) => each.id === at.section)?.name ?? null;
      dragged.moveTo(name, at.before);
      end();
    },
  };
  return { dragged, landing, start: setStarted, end, handlers };
}

/** A found line, its matched words marked. */
function Marked({ text }: { text: string }) {
  let at = 0;
  return matchParts(text).map((part) => {
    const key = at;
    at += part.text.length;
    return part.match ? <mark key={key}>{part.text}</mark> : <span key={key}>{part.text}</span>;
  });
}

/** Where a search's result opens, and the line that holds it, if it was said. */
interface Result {
  project: string;
  chat?: string;
  line?: string;
}
/** The most chats a search draws by their names: a letter is in most of them. */
const CHATS_NAMED = 50;
/** A search's rows: names and titles that hold it at once, then the
 * conversations whose lines hold it, each once. Of more than `CHATS_NAMED`
 * chats `named` so, the first of a rail stay: pinned, then newest; the rest
 * are left out of what was `found` too, which answers names as well. */
function resultsOf(store: Store, needle: string, found: readonly Found[]) {
  const named = (name: string) => name.toLocaleLowerCase().includes(needle);
  const chats = store.conversations.filter(
    (each): each is Chat => each.kind === "chat" && named(each.name),
  );
  const rail = railOf(chats);
  const cut = new Set<string | undefined>(
    [...rail.rows, ...rail.archived].slice(CHATS_NAMED).map(({ chat }) => chat.id),
  );
  const rows: Result[] = [
    ...store.projects.filter((project) => named(project.name)).map(({ id }) => ({ project: id })),
    ...chats.filter((each) => !cut.has(each.id)).map(({ id, project }) => ({ project, chat: id })),
  ];
  for (const each of found)
    if (
      !cut.has(each.chat) &&
      !rows.some((row) => row.project === each.project && row.chat === each.chat)
    )
      rows.push({
        project: each.project,
        ...(each.chat ? { chat: each.chat } : {}),
        ...(each.lines[0] ? { line: each.lines[0].text } : {}),
      });
  return { rows, named: chats.length };
}

/** A search's results, each opening where it was said. */
function Results({
  store,
  needle,
  found,
  shown,
  show,
  named,
}: {
  store: Store;
  needle: string;
  found: Read<{ readonly found: readonly Found[]; readonly more: boolean }, CodedFailure>;
  shown: Shown;
  show(shown: Shown): void;
  /** Its computer is named in the list: having found nothing, it shows nothing. */
  named: boolean;
}) {
  if (found.kind === "failed")
    return <ProblemNotice className="projects-sidebar-problem" problem={found.problem} />;
  const { rows, named: chats } = resultsOf(
    store,
    needle,
    found.kind === "ready" ? found.value.found : [],
  );
  if (!rows.length && named && found.kind === "ready") return null;
  if (!rows.length)
    return (
      <p className="projects-hint" role="status">
        {found.kind === "ready" ? "No matches." : "Looking…"}
      </p>
    );
  const hints = [
    chats > CHATS_NAMED && `Only ${CHATS_NAMED} of the ${chats} chats named so`,
    found.kind === "ready" && found.value.more && "Only the newest ten that said it",
  ];
  return (
    <>
      <ul className="projects-list projects-results" aria-label="Found">
        {rows.map((row) => (
          <ResultRow
            key={`${row.project}:${row.chat ?? ""}`}
            store={store}
            row={row}
            shown={shown}
            show={show}
          />
        ))}
      </ul>
      {hints.map(
        (hint) =>
          hint && (
            <p key={hint} className="projects-hint" role="status">
              {hint}: add a word to narrow.
            </p>
          ),
      )}
    </>
  );
}

function ResultRow({
  store,
  row: { project: id, chat: chatId, line },
  shown,
  show,
}: {
  store: Store;
  row: Result;
  shown: Shown;
  show(shown: Shown): void;
}) {
  const project = store.projects.find((each) => each.id === id);
  const chat = chatId ? store.conversations.find((each) => each.id === chatId) : undefined;
  if (!project || (chatId && !chat)) return null;
  const place: Shown = chat ? { chat: chat.id } : { project: id };
  const title = chat?.name;
  return (
    <li>
      <button
        type="button"
        className="projects-result"
        aria-current={isShown(shown, place) ? "page" : undefined}
        onClick={() => show(place)}
      >
        <span className="projects-result-head">
          <span className="projects-row-title">{title ?? project.name}</span>
        </span>
        {title && <span className="projects-result-where">{project.name}</span>}
        {line && (
          <span className="projects-result-line">
            <Marked text={line} />
          </span>
        )}
      </button>
    </li>
  );
}
