import type { LayoutProps, Navigate, PlaceProps } from "@matter/sdk/window";
import {
  useComputer,
  useEverywhere,
  useLive,
  useNavigate,
  useWindowName,
} from "@matter/sdk/window";
import { ListState, SidebarLayout, useInHand, useSidebar, useWindowInSight } from "@matter/ui";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from "react";
import type { Chat, Store } from "../src/model.js";
import { projectsService } from "../src/service.js";
import { EditAsk } from "./asks.js";
import { ChatPage } from "./ChatPage.js";
import { NewProjectDialog } from "./dialogs.js";
import { Looks, useLooked } from "./looked.js";
import { NewChatField } from "./NewChatField.js";
import { ProjectPage } from "./ProjectPage.js";
import { ProjectPanel } from "./ProjectPanel.js";
import { ProjectsSidebar } from "./ProjectsSidebar.js";
import type { views } from "./views.js";

/** What the window shows, as its place says. */
export type Shown = PlaceProps<typeof views, "projects">["params"];

/** The project the window last showed on each computer, by its `on`, which
 * names that computer's Projects for the page's life. Module state lives as
 * long as this loaded copy of the code, and one copy can draw another
 * computer's things (a window that moved there, a kept copy), so it is kept
 * per computer. */
const lastShown = new Map<string, string>();
/** A Matter page starts with no project shown yet: a test starts one here. */
export const pageStarts = () => {
  lastShown.clear();
};

/** A line where the eye starts, as the empty window has it. */
const Centred = ({ children }: { children: string }) => (
  <div className="projects-welcome">
    <p role="status">{children}</p>
  </div>
);

export function placed(shown: Shown, { projects, conversations }: Store) {
  const chat = shown.chat
    ? conversations.find((each): each is Chat => each.kind === "chat" && each.id === shown.chat)
    : undefined;
  const project = projects.find((each) => each.id === (chat?.project ?? shown.project));
  const main = project && conversations.find((each) => each.id === project.conversation);
  return { chat, project, main };
}

/** What the window is called: its project, and in the hand, where its name is
 * the page's only title, the chat it shows. */
export function windowName(shown: Shown, store: Store, hand = false) {
  const { chat, project } = placed(shown, store);
  return (hand ? chat?.name : undefined) ?? project?.name;
}

export const WHAT_A_PROJECT_IS =
  "A project is a folder your agents work in, with a main agent you talk to.";

/** What the layout tells the page in it: where the window is (`usePlace`), and its forms. */
const PageContext = createContext<{
  place: Shown;
  /** What it showed was just deleted. */
  gone: boolean;
  edit(project: string): void;
  create(): void;
} | null>(null);

/** The list, the page and the project's panel, which stay while the page changes. */
export function ProjectsLayout(props: LayoutProps<typeof views>) {
  return (
    <NewChatField>
      <Pages {...props} />
    </NewChatField>
  );
}

function Pages({ client, place: { params }, children }: LayoutProps<typeof views>) {
  const navigate = useNavigate<typeof views>();
  const store = useLive(projectsService.state);
  const live = useLive(projectsService.live);
  const everywhere = useEverywhere(projectsService.state);
  const computer = useComputer();
  const at = computer?.on;
  // New project's form, and the project whose form the window's head opened,
  // each by the computer it was opened on: the window moved to another, they
  // close, never acting there.
  const [creatingOn, setCreatingOn] = useState<{ on: string | undefined }>();
  const [editingOn, setEditingOn] = useState<{ on: string | undefined; project: string }>();
  if ((creatingOn && creatingOn.on !== at) || (editingOn && editingOn.on !== at)) {
    setCreatingOn(undefined);
    setEditingOn(undefined);
  }
  const creating = creatingOn !== undefined;
  const editing = editingOn?.project;
  const create = useCallback(() => setCreatingOn({ on: at }), [at]);
  const { place, gone, open } = usePlace(params, store, navigate, at);
  const hand = useInHand();
  useWindowName(windowName(place, store, hand));
  useAskedForm(place, navigate, create);
  const show = useCallback((shown: Shown) => navigate("projects", shown), [navigate]);
  const page = useMemo(
    () => ({ place, gone, create, edit: (project: string) => setEditingOn({ on: at, project }) }),
    [place, gone, create, at],
  );
  if (!live.ready) return <ListState tone="loading">Starting…</ListState>;
  const { project } = placed(place, store);
  const sidebar = (
    <>
      <ProjectsSidebar shown={place} open={open} create={create} />
      {/* In the layout, so in the hand the project it makes comes over the list. */}
      {creating && (
        <NewProjectDialog
          // Made on the window's computer, named while several are listed.
          computer={everywhere.length > 1 ? computer?.name : undefined}
          sections={store.sections}
          client={client}
          onClose={() => setCreatingOn(undefined)}
          onCreated={(created) => show({ project: created })}
        />
      )}
    </>
  );
  return (
    <PageContext.Provider value={page}>
      <Looks>
        {project ? (
          <SidebarLayout
            width={256}
            sidebar={sidebar}
            endPanel={
              <ProjectPanel key={project.id} project={project} client={client} shown={place} />
            }
            // In the hand it is the project's own page, under its name.
            endPanelLabel={hand ? project.name : "Project"}
            endPanelIcon="folder"
            endPanelWidth={300}
          >
            {children}
          </SidebarLayout>
        ) : (
          <SidebarLayout width={256} sidebar={sidebar}>
            {children}
          </SidebarLayout>
        )}
      </Looks>
      <EditAsk store={store} editing={editing} close={() => setEditingOn(undefined)} />
    </PageContext.Provider>
  );
}

interface Showed {
  readonly project: string;
  readonly chat?: string | undefined;
}

function goneFrom(params: Shown, store: Store, showed: Showed | undefined): Shown | undefined {
  if (!showed) return undefined;
  const { chat, project } = placed(params, store);
  const went = params.chat
    ? params.chat === showed.chat && !chat
    : params.project === showed.project && !project;
  if (!went) return undefined;
  return store.projects.some((each) => each.id === showed.project) && params.chat
    ? { project: showed.project }
    : {};
}

/** Where the window is. What it showed that is deleted, here or anywhere,
 * takes it to where `goneFrom` says, the moment the state says so: whatever
 * deleted it waits on nothing more. Shown nothing, it opens the project it
 * last showed, else the newest. And the project the person is in, the one
 * it was last in while what it shows was deleted. */
function usePlace(
  params: Shown,
  store: Store,
  navigate: Navigate<typeof views>,
  at: string | undefined,
) {
  // The project this window was last in, for when what it shows is deleted,
  // and what it showed: each of the computer it was on.
  const [beenOn, setBeen] = useState<{ on: string | undefined; project: string }>();
  const [showedOn, setShowed] = useState<Showed & { on: string | undefined }>();
  const been = beenOn?.on === at ? beenOn?.project : undefined;
  const showed = showedOn?.on === at ? showedOn : undefined;
  const remembered = at === undefined ? undefined : lastShown.get(at);
  const left = goneFrom(params, store, showed);
  const asked = left ?? params;
  const opening =
    !asked.project && !asked.chat
      ? (store.projects.find((each) => each.id === remembered) ?? store.projects.at(-1))
      : undefined;
  const place = opening ? { ...asked, project: opening.id } : asked;
  const moved = place !== params;
  const go = useEffectEvent(() => navigate("projects", place));
  useEffect(() => {
    if (moved) go();
  }, [moved, place.project, place.chat]);
  const found = placed(place, store);
  const shownProject = found.project?.id;
  const shownChat = found.chat?.id;
  useEffect(() => {
    if (!shownProject) return;
    if (at !== undefined) lastShown.set(at, shownProject);
    setBeen({ on: at, project: shownProject });
    setShowed({ on: at, project: shownProject, chat: shownChat });
  }, [shownProject, shownChat, at]);
  return { place, gone: left !== undefined, open: shownProject ?? been };
}

/** Opened to make a project, as Matter's palette does: the form, once, where the window is. */
function useAskedForm(place: Shown, navigate: Navigate<typeof views>, create: () => void) {
  const asked = place.new === true;
  const openForm = useEffectEvent(() => {
    create();
    const { new: _, ...rest } = place;
    navigate("projects", rest);
  });
  useEffect(() => {
    if (asked) openForm();
  }, [asked]);
}

/** The page the window shows, where its layout says it is. */
export function ProjectsPlace({ client }: PlaceProps<typeof views, "projects">) {
  const store = useLive(projectsService.state);
  const live = useLive(projectsService.live);
  const page = useContext(PageContext);
  const { chat, project, main } = placed(page?.place ?? {}, store);
  // In the hand what it shows may be behind the list, or the project's own page,
  // and what takes a deleted one's place the person hasn't gone to yet.
  const inSight = useWindowInSight();
  const covered = useInHand() && (!inSight || page?.gone === true);
  useLooked(live.agents, covered ? undefined : (chat ?? main)?.key);
  // In the hand what is deleted under the person takes them to the list.
  const { showList } = useSidebar();
  const toList = useEffectEvent(showList);
  const gone = page?.gone === true;
  useEffect(() => {
    if (gone) toList();
  }, [gone]);
  if (!page) return null;
  const { place, edit, create } = page;
  if (place.chat && (!chat || !project)) return <Centred>This chat was deleted.</Centred>;
  if (place.project && !project) return <Centred>This project was deleted.</Centred>;
  if (chat && project && main)
    return <ChatPage key={chat.id} main={main} chat={chat} live={live} client={client} />;
  if (project && main)
    return (
      <ProjectPage
        key={project.id}
        project={project}
        main={main}
        live={live}
        client={client}
        edit={edit}
      />
    );
  return (
    <div className="projects-welcome">
      <p>{WHAT_A_PROJECT_IS}</p>
      <button type="button" className="projects-primary" onClick={create}>
        New project
      </button>
    </div>
  );
}
