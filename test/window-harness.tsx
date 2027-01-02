// What the window's tests share: the window drawn as Matter draws it, over a
// run's port the test answers for, the fixtures it draws, and the DOM read by
// role, label and visible text.
import type { GluonRef } from "@matter/sdk";
import type { QuarkClient } from "@matter/sdk/window";
import {
  type TestProblem,
  testClient,
  testFailure,
  testFrame,
  testGluons,
  testPeers,
  testWindowPort,
} from "@matter/testing";
import type { AgentConversationProps, WindowActions, WindowDock, WindowLocation } from "@matter/ui";
import {
  act,
  type ComponentProps,
  type JSX,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";
import { ProjectsWriteFailed } from "../public/errors.js";
import type { AgentStatus } from "../src/journals.js";
import type { Store } from "../src/model.js";
import { type Found, type LiveState, type OfferedEngine, projectsService } from "../src/service.js";
import ui from "../ui/index.js";
import { pageStarts, type Shown } from "../ui/ProjectsWindow.js";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Matter draws an agent's conversation and tests it; Projects' part is what it
 * hands Matter, kept here by agent key, with the quark's own lines drawn. */
const hoisted = vi.hoisted(
  (): {
    handed: Map<string, AgentConversationProps>;
    picks: number[];
    box: { open: boolean; changed: Set<() => void> };
  } => ({
    picks: [],
    handed: new Map(),
    box: { open: true, changed: new Set() },
  }),
);
/** Matter's message box, off until its conversation is read, holding its words itself. */
function MessageBox({ name }: { name: string }) {
  const [words, setWords] = useState("");
  const open = useSyncExternalStore(
    (changed) => {
      hoisted.box.changed.add(changed);
      return () => hoisted.box.changed.delete(changed);
    },
    () => hoisted.box.open,
  );
  return (
    <textarea
      aria-label={`Message ${name}`}
      disabled={!open}
      value={words}
      onChange={(event) => setWords(event.target.value)}
    />
  );
}
/** Whether the message boxes take words yet; until the test ends. */
export const boxesOpen = (open: boolean) =>
  act(async () => {
    hoisted.box.open = open;
    for (const changed of hoisted.box.changed) changed();
  });
/** The engines Matter offers a new project, as `engines` answers them. */
export const engines: { offered: OfferedEngine[] } = {
  offered: [
    {
      id: "claude",
      name: "Claude",
      fork: "anywhere",
      asksEveryTime: false,
    },
    {
      id: "codex",
      name: "Codex",
      fork: "anywhere",
      asksEveryTime: false,
    },
  ],
};
vi.mock("@matter/ui", async (importActual) => {
  const actual = await importActual<typeof import("@matter/ui")>();
  return {
    ...actual,
    // What the sidebar says it picked, which a drawer over the page puts itself away for.
    useSidebar: () => {
      const sidebar = actual.useSidebar();
      return {
        ...sidebar,
        picked: () => {
          hoisted.picks.push(Date.now());
          sidebar.picked();
        },
      };
    },
    // In the hand, a page's bar and what its "…" holds, as Matter's frame draws them.
    WindowDock: ({ label, children, lead }: ComponentProps<typeof WindowDock>) =>
      actual.useInHand() && (
        <section aria-label={`Bar ${label}`}>
          {children}
          {lead && (
            <button type="button" onClick={lead.onSelect}>
              {lead.label}
            </button>
          )}
        </section>
      ),
    WindowActions: (props: ComponentProps<typeof WindowActions>) => {
      const { WindowActions, useInHand } = actual;
      if (!useInHand()) return <WindowActions {...props} />;
      return (
        <section aria-label="More">
          {(props.more ?? []).flat().map((each) => (
            <button
              key={each.label}
              type="button"
              onClick={each.kind === "submenu" ? undefined : each.onSelect}
            >
              {each.label}
            </button>
          ))}
        </section>
      );
    },
    AgentConversation: (props: AgentConversationProps) => {
      // Projects keeps no messages: the one-agent form, always.
      hoisted.handed.set(props.agent.key, props);
      // The mark its answers are signed with, as Matter draws it.
      return (
        <section aria-label={`Conversation ${props.agent.key}`}>
          {props.agent.mark}
          {props.notices}
          <MessageBox name={props.agent.key} />
        </section>
      );
    },
  };
});
export const conversation = hoisted;
/** Matter's frame the window is drawn in, once `inTheHand` or `framed`. */
let phone: ReturnType<typeof testFrame> | undefined;
/** The page is in the hand from the next draw on, until the test ends. */
export const inTheHand = () => {
  phone = testFrame({ hand: true });
};
/** The window is in Matter's frame at the desk from the next draw on, until the test ends. */
export const framed = () => {
  phone = testFrame();
};
/** Whether the framed window is in sight, or behind another. */
export const inSight = (is: boolean) => act(async () => phone?.setInSight(is));
/** The page is wide now, as a tablet turned: no longer in the hand. */
export const widen = () => act(async () => phone?.setCompact(false));
/** The phone's Back. */
export const back = () => act(async () => void phone?.back());
/** The page that shows in the hand, the only one in reach. */
export const pageShown = () =>
  (["list", "item", "end"] as const).find(
    (_, at) =>
      !document
        .querySelector([".matter-sidebar", ".matter-sidebar-main", ".matter-end-panel"][at] ?? "")
        ?.hasAttribute("inert"),
  );
/** How many times the sidebar said it picked a place. */
export const picks = () => hoisted.picks.length;
export const handed = (key: string): AgentConversationProps => {
  const props = conversation.handed.get(key);
  if (!props) throw new Error(`No conversation with ${key}`);
  return props;
};

// The test DOM lays nothing out, so nothing it observes ever resizes.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

export const atRest: AgentStatus = {
  engine: "claude",
  settled: true,
};
const checkout: GluonRef = {
  quark: { id: "code", installation: "i-code", title: "Code" },
  kind: "session",
  id: "s1",
  title: "Checkout",
};
export const store: Store = {
  projects: [
    {
      id: "p1",
      name: "Apartment",
      folder: "/work/apartment",
      instructions: "Keep costs under 2000.",
      conversation: "c1",
      items: [{ kind: "link", url: "https://example.com/lease" }],
      gluons: [checkout],
      section: null,
      position: 0,
    },
    {
      id: "p2",
      name: "Garden",
      folder: "/work/garden",
      instructions: "",
      conversation: "c2",
      items: [],
      gluons: [],
      section: null,
      position: 1,
    },
  ],
  conversations: [
    {
      kind: "main",
      id: "c1",
      project: "p1",
      key: "mp1",
      name: "Reader",
      engine: "claude",
      at: 0,
      paused: false,
    },
    {
      kind: "main",
      id: "c2",
      project: "p2",
      key: "mp2",
      name: "Gardener",
      engine: "codex",
      at: 0,
      paused: true,
    },
    {
      kind: "chat",
      id: "h1",
      project: "p1",
      key: "chath1",
      name: "Kitchen budget",
      titled: true,
      engine: "claude",
      at: 5,
      paused: true,
    },
  ],
  sections: [],
};
/** A chat of the project's, as the store keeps it. */
export const chatOf = (
  id: string,
  name: string,
  at: number,
  more: Partial<Store["conversations"][number]> = {},
) => {
  const kitchen = store.conversations.find((each) => each.id === "h1");
  if (kitchen?.kind !== "chat") throw new Error("No chat h1");
  return {
    ...kitchen,
    id,
    key: `chat${id}`,
    name,
    at,
    paused: false,
    ...more,
  } as Store["conversations"][number];
};
const mainOf = (id: string, project: string, name: string) =>
  ({
    kind: "main",
    id,
    project,
    key: `m${project}`,
    name,
    engine: "claude",
    at: 0,
    paused: false,
  }) as const;
/** Apartment on its own, Garden and Shed in Work, Attic in Home; Home first. */
export const sectioned: Store = {
  ...store,
  projects: [
    ...store.projects.map((each) => (each.id === "p2" ? { ...each, section: "s2" } : each)),
    {
      ...(store.projects[1] as Store["projects"][number]),
      id: "p3",
      name: "Shed",
      conversation: "c3",
      section: "s2",
      position: 2,
    },
    {
      ...(store.projects[1] as Store["projects"][number]),
      id: "p4",
      name: "Attic",
      conversation: "c4",
      section: "s1",
      position: 3,
    },
  ],
  conversations: [
    ...store.conversations,
    mainOf("c3", "p3", "Shedder"),
    mainOf("c4", "p4", "Keeper"),
  ],
  sections: [
    { id: "s1", name: "Home" },
    { id: "s2", name: "Work" },
  ],
};
/** Another project in Work, after the rest. */
export const withYard = (kept: Store): Store => ({
  ...kept,
  projects: [
    ...kept.projects,
    {
      ...(sectioned.projects[1] as Store["projects"][number]),
      id: "p5",
      name: "Yard",
      conversation: "c5",
      position: 4,
    },
  ],
  conversations: [...kept.conversations, mainOf("c5", "p5", "Yarder")],
});
/** The window's clock in tests that read times: Date alone is fixed, so
 * nothing else waits on it. */
export const NOW = Date.UTC(2026, 9, 28, 12);
export const live: LiveState = {
  ready: true,
  agents: {
    mp1: {
      status: atRest,
      answer: {
        text: "The deposit is **two months** of rent.\n\nThe rest of the lease is standard.",
        at: NOW - 2 * 60_000,
      },
    },
  },
};

/** What the window asked its run for the person, by method, in order. */
export const requested: [string, unknown][] = [];
/** What the window reads to draw itself: the agents it opens, the engines it offers. */
const DRAWING = new Set(["openConversation", "engines"]);
/** Those reads, by method, in order. */
export const reads: [string, unknown][] = [];
/** The methods the run refuses, as a full disk would. */
export const refusing = new Set<string>();
/** The methods whose next call alone the run refuses. */
export const refusingOnce = new Set<string>();
/** What a search answers. */
export const found: Found[] = [];
/** Whether the search found more than it answers. */
export const finding = { more: false };
/** The names the window gave itself, in order, as Matter's tab and title bar take them. */
export let named: readonly (string | null)[] = [];
/** What a refusal reads as at the window: the failure as Matter's boundary sends it. */
const refusal: TestProblem = (() => {
  const failed = new ProjectsWriteFailed({ file: "projects.db", cause: new Error("ENOSPC") });
  return {
    code: failed._tag,
    message: failed.message,
    ...(failed.guidance ? { guidance: failed.guidance } : {}),
    detail: { file: failed.file },
  };
})();
/** Its words, as the window shows them. */
export const REFUSED = refusal.message;
/** Each method's answer, in its declared output's JSON form; the rest answer nothing. */
export const answers: Record<string, (input: never) => unknown> = {
  createProject: ({ name, folder, instructions }: Record<string, string>) => ({
    id: "p3",
    name,
    folder,
    instructions,
    conversation: "c3",
    items: [],
    gluons: [],
    section: null,
    position: 2,
  }),
  startChat: () => store.conversations.find((each) => each.kind === "chat"),
  engines: () => engines.offered,
  search: () => ({ found, more: finding.more }),
  nameChat: () => "Tile budget",
  nameProject: () => "Flat renovation",
  nameSection: () => "Workshop",
};
/** The calls the test holds unanswered, by method, until it lets them answer. */
const held = new Map<string, Promise<void>>();
/** Holds every call of `method` from now until the returned `answer` runs, as
 * a slow disk would. Held again before then, the calls that come after wait
 * on the later hold: a test answers them one at a time. */
export function hold(method: string) {
  let resolve = () => {};
  const wait = new Promise<void>((settle) => {
    resolve = settle;
  });
  held.set(method, wait);
  return () =>
    act(async () => {
      if (held.get(method) === wait) held.delete(method);
      resolve();
    });
}

/** A quark's run as the window reaches it: its state and live values, which
 * the test changes, and its methods' answers. */
function runOf(values: { state: Store; live: LiveState }) {
  const now = { ...values };
  const run = testWindowPort();
  for (const ref of Object.values(projectsService)) {
    if (typeof ref !== "object" || ref === null || !("kind" in ref) || ref.kind !== "method")
      continue;
    run.on(ref as never, async (input: unknown, signal: AbortSignal) => {
      (DRAWING.has(ref.member) ? reads : requested).push([ref.member, input]);
      const wait = held.get(ref.member);
      if (wait)
        await new Promise<void>((resolve) => {
          void wait.then(resolve);
          signal.addEventListener("abort", () => resolve());
        });
      if (refusing.has(ref.member) || refusingOnce.delete(ref.member)) throw testFailure(refusal);
      return answers[ref.member]?.(input as never);
    });
  }
  run.set(projectsService.state, values.state);
  run.set(projectsService.live, values.live);
  const change = (next: { state: Store; live: LiveState }) => {
    if (now.state !== next.state) {
      now.state = next.state;
      run.set(projectsService.state, next.state);
    }
    if (now.live !== next.live) {
      now.live = next.live;
      run.set(projectsService.live, next.live);
    }
  };
  return { ...run, port: run, change };
}

/** Moves the window drawn last, as Matter does when it brings the person to a place there. */
let moveTo: (location: WindowLocation) => void = () => {
  throw new Error("No window is drawn");
};
export const go = (params: Shown) => act(async () => moveTo({ view: "projects", params }));

/** A window as Matter holds it: at its place, which navigate moves, named as it says. */
export function Window({ params, client }: { params: Shown; client: QuarkClient }) {
  const [win] = useState(() => {
    if (!drawn) throw new Error("No window is drawn");
    if (!ui.View) throw new Error("Projects draws no window");
    const driver = testPeers([{ name: "studio", port: drawn.run.port, here: drawn.here }]);
    const quark = { id: "projects", installation: drawn.page };
    return driver.window(<ui.View client={client} />, {
      at: { view: "projects", params },
      quark,
    });
  });
  useEffect(() => {
    moveTo = (to) => win.navigate(to);
    named = win.titleChanges;
  }, [win]);
  return win.element;
}
/** A project as a gluon, where another quark holds it. */
export function Glance({
  id,
  open,
  place = "preview",
  framed = true,
}: {
  id: string;
  open(at: WindowLocation): void;
  place?: "preview" | "pane";
  framed?: boolean;
}) {
  const Gluon = ui.gluons?.project;
  if (!Gluon) throw new Error("Projects offers no project gluon");
  return <Gluon id={id} client={testClient()} place={place} framed={framed} open={open} />;
}

/** Matter's side of the gluons a window holds: each as its owner describes it. */
const gluons = testGluons({
  iconOf: () => "icon.svg",
  describe: (gluon) => ({ state: "live", title: gluon.title, status: "Working", needsYou: false }),
});

let container: HTMLDivElement;
let root: Root;
/** The run the drawn window is bound to, and the page it is drawn on. */
let drawn:
  | {
      run: ReturnType<typeof runOf>;
      page: string;
      here: boolean;
      /** Matter's word that the person isn't at the window's computer. */
      away: ReturnType<typeof testPeers>;
    }
  | undefined;
/** The Matter page the last window was drawn on, which remembers what it showed. */
let startedPage: string | undefined;
let pages = 0;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  requested.length = 0;
  hoisted.picks.length = 0;
  hoisted.box.open = true;
  phone = undefined;
  reads.length = 0;
  named = [];
  refusing.clear();
  refusingOnce.clear();
  found.length = 0;
  finding.more = false;
});
afterEach(async () => {
  vi.useRealTimers();
  conversation.handed.clear();
  held.clear();
  await act(async () => root.unmount());
  drawn = undefined;
  container.remove();
});

/** Draws the window over a run of its quark, as Matter draws it: in its
 * quark's scope, bound to the run's port, at `params`. Drawn again before
 * `again()`, it is the same window of the same run, whose state became
 * `store` and `value`. */
export async function draw(
  params: Shown = {},
  {
    store: kept = store,
    value = live,
    client = testClient(),
    page,
    shown = <Window params={params} client={client} />,
    here = true,
  }: {
    store?: Store;
    value?: LiveState;
    client?: QuarkClient;
    page?: string;
    shown?: JSX.Element;
    /** Whether the person is at the window's computer: false is another computer's Matter, or a phone. */
    here?: boolean;
  } = {},
) {
  const values = { state: kept, live: value };
  await act(async () => {
    if (drawn) {
      drawn.here = here;
      drawn.run.change(values);
    } else {
      const next = page ?? `page-${++pages}`;
      // A page of its own starts with nothing shown; the same page remembers.
      if (next !== startedPage) pageStarts();
      startedPage = next;
      const run = runOf(values);
      drawn = {
        run,
        page: next,
        here,
        away: testPeers([{ name: "studio", port: run.port, here: false }]),
      };
    }
    const quark = { id: "projects", installation: drawn.page };
    const body = gluons.wrap(<Suspense>{shown}</Suspense>);
    const { element } = (here ? drawn.run : drawn.away).window(body, { quark });
    root.render(phone ? phone.wrap(element) : element);
  });
}
/** The window closed, and the next `draw` a new one over a new run. */
export async function again() {
  await act(async () => root.unmount());
  conversation.handed.clear();
  drawn = undefined;
  root = createRoot(container);
}

/** The text a node reads as, without its hidden parts. */
const textOf = (node: Node): string =>
  node instanceof Element
    ? node.getAttribute("aria-hidden") === "true"
      ? ""
      : (node.getAttribute("aria-label") ?? [...node.childNodes].map(textOf).join(" "))
    : (node.textContent ?? "");
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
/** An element's role: its own, else its element's, for the elements this window draws. */
const roleOf = (element: Element): string | undefined => {
  const own = element.getAttribute("role");
  if (own) return own;
  // A section is a region only when it is named, as ARIA has it.
  if (
    element.tagName === "SECTION" &&
    !element.hasAttribute("aria-label") &&
    !element.hasAttribute("aria-labelledby")
  )
    return undefined;
  if (element instanceof HTMLInputElement)
    return ({ search: "searchbox", radio: "radio", text: "textbox", url: "textbox" } as const)[
      element.type as "search" | "radio" | "text" | "url"
    ];
  return (
    {
      BUTTON: "button",
      TEXTAREA: "textbox",
      MARK: "mark",
      LI: "listitem",
      FIGURE: "figure",
      NAV: "navigation",
      ASIDE: "complementary",
      SECTION: "region",
      FIELDSET: "group",
      UL: "list",
      A: "link",
      IMG: "img",
      H1: "heading",
      H2: "heading",
      H3: "heading",
    } as Record<string, string>
  )[element.tagName];
};
/** An element's accessible name: what labels it, else, for a button, a menu item, a mark, a link or a heading, its text. */
export const nameOf = (element: Element): string => {
  const by = element.getAttribute("aria-labelledby");
  if (by)
    return tidy(
      by
        .split(" ")
        .map((id) => {
          const label = document.getElementById(id);
          return label ? textOf(label) : "";
        })
        .join(" "),
    );
  const label = element.getAttribute("aria-label");
  if (label !== null) return tidy(label);
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
    return tidy([...(element.labels ?? [])].map(textOf).join(" "));
  const role = roleOf(element);
  return role === "button" ||
    role === "menuitem" ||
    role === "mark" ||
    role === "link" ||
    role === "heading"
    ? tidy(textOf(element))
    : "";
};
/** The lines an element reads as, laid out as a browser lays them: a line
 * break or a block starts the next. */
export const linesOf = (element: Element): string[] => {
  const lines = [""];
  const read = (node: Node) => {
    if (!(node instanceof Element)) {
      lines[lines.length - 1] += node.textContent ?? "";
      return;
    }
    if (node.getAttribute("aria-hidden") === "true") return;
    if (node.tagName === "BR") {
      lines.push("");
      return;
    }
    const label = node.getAttribute("aria-label");
    const block = BLOCKS.has(node.tagName);
    if (block) lines.push("");
    if (label !== null) lines[lines.length - 1] += ` ${label} `;
    else for (const child of node.childNodes) read(child);
    if (block) lines.push("");
  };
  read(element);
  return lines.map(tidy).filter(Boolean);
};
const BLOCKS = new Set([
  "P",
  "DIV",
  "SECTION",
  "UL",
  "OL",
  "LI",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
]);
/** The path of the mark drawn inside `within`: which agent's it is. */
export const markIn = (within: Element) =>
  within.querySelector("svg path")?.getAttribute("d") ?? undefined;
/** Every element with `role`, and `name` when given, inside `within`. */
export const all = (role: string, name?: string, within: ParentNode = document.body) =>
  [...within.querySelectorAll("*")].filter(
    (each) => roleOf(each) === role && (name === undefined || nameOf(each) === name),
  );
/** The one element with `role`, and `name` when given, inside `within`. */
export function one<T extends Element = HTMLElement>(
  role: string,
  name?: string,
  within?: ParentNode,
): T {
  const found = all(role, name, within);
  if (found.length !== 1) throw new Error(`${found.length} ${role}s named ${name ?? "anything"}`);
  return found[0] as T;
}
/** What each element with `role` inside `within` reads, in order. */
export const texts = (role: string, within?: ParentNode) =>
  all(role, undefined, within).map((each) => tidy(textOf(each)));
export const button = (name: string, within?: ParentNode) =>
  one<HTMLButtonElement>("button", name, within);
export const region = (name: string) => one("region", name);
export const panel = () => one("complementary", "Project");
export const sidebar = () => one("navigation", "Projects");
/** Whether `element` is inside an element with `role`. */
const inside = (element: Element, role: string) => {
  for (let at = element.parentElement; at; at = at.parentElement)
    if (roleOf(at) === role) return true;
  return false;
};

const rowMenu = (each: Element) =>
  each.getAttribute("aria-haspopup") === "menu" && inside(each, "list");

export const rows = (project: string) =>
  all("button", undefined, one("region", project, sidebar()))
    .filter((each) => !rowMenu(each))
    .map(nameOf);
/** The names of the rows in `list`, without their menus. */
export const under = (list: string) =>
  all("button", undefined, one("list", list))
    .filter((each) => !rowMenu(each))
    .map(nameOf);
/** How a row of the sidebar stands, as the mark on it or at its right says. */
export const stateOf = (row: string) =>
  button(row, sidebar()).querySelector("[data-state]")?.getAttribute("data-state");
export const menuitems = () => {
  const menus = all("menu");
  return all("menuitem", undefined, menus.at(-1) ?? document.body).map(nameOf);
};

export const rowOptions = (kind: "chat", title: string) => {
  const found = all("button", undefined, sidebar()).filter((each) =>
    nameOf(each).startsWith(`Options for ${kind} ${title}, started `),
  );
  if (found.length !== 1) throw new Error(`${found.length} menus of ${kind} ${title}`);
  return found[0] as HTMLButtonElement;
};
/** A section's heading, by what it reads. */
export const heading = (name: string) =>
  button(name, one("group", name.replace(/ (Paused|Failed)$/, "")));
/** The projects shown inside `within`, in order. */
export const projectNames = (within: ParentNode) =>
  all("region", undefined, within)
    .filter((each) => !each.closest("[hidden]"))
    .map((each) => each.getAttribute("aria-label") ?? "");

export const click = (element: HTMLElement) => act(async () => element.click());
/** A key pressed on `element`: answers whether its default still goes on, as the
 * browser's next step would (the Enter that presses what the keyboard is on). */
export const press = async (element: Element, key: string, init: KeyboardEventInit = {}) => {
  let goesOn = true;
  await act(async () => {
    goesOn = element.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
    );
  });
  return goesOn;
};
export const type = (input: HTMLTextAreaElement | HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
