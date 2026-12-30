// @vitest-environment jsdom
// The sidebar over several computers that run Projects: each computer's
// projects in a block of their own under its name, in the page's order;
// a row of another computer's opens and acts there; with one computer
// nothing is named.

import { testClient, testFrame, testPeers, testWindowPort } from "@matter/testing";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { Store } from "../src/model.js";
import { projectsService } from "../src/service.js";
import { PROJECT_DRAG } from "../ui/dragging.js";
import { ProjectsSidebar } from "../ui/ProjectsSidebar.js";
import { ProjectsLayout, ProjectsPlace, type Shown } from "../ui/ProjectsWindow.js";
import { views } from "../ui/views.js";
import { engines, live, store } from "./window-harness.js";

const page = vi.hoisted(() => ({ hand: false }));
// Matter draws an agent's conversation; Projects' part is what it hands Matter.
vi.mock("@matter/ui", async (importActual) => ({
  ...(await importActual<typeof import("@matter/ui")>()),
  AgentConversation: () => null,
  useInHand: () => page.hand,
}));
/** The page in its layout, as `defineUi` draws them. */
const Placed = ({ params }: { params: Shown }) => {
  const client = testClient();
  return (
    <ProjectsLayout client={client} place={{ view: "projects", params }}>
      <ProjectsPlace client={client} params={params} />
    </ProjectsLayout>
  );
};

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Another computer's projects: the same shape, other names. */
const towers: Store = {
  ...store,
  projects: store.projects.map((project, at) => ({
    ...project,
    name: ["Benchmarks", "Pipeline", "Evals"][at] ?? project.name,
  })),
};

/** The chat a computer makes when asked for one: "h9". */
const made = {
  kind: "chat" as const,
  id: "h9",
  project: "p1",
  key: "chath9",
  name: "New chat",
  titled: false,
  engine: "claude",
  at: 9,
  paused: false,
};
/** A computer running Projects, holding `kept`. */
const computer = (name: string, kept: Store) => {
  const run = testWindowPort();
  run.on(projectsService.engines, () => engines.offered);
  run.on(projectsService.startChat, () => made);
  run.on(projectsService.search, () => ({ found: [], more: false }));
  run.set(projectsService.state, kept);
  run.set(projectsService.live, live);
  return { name, port: run, run };
};

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(() => {
  page.hand = false;
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
});
/** Draws `node`; drawn again, the same window, drawn anew. */
const draw = async (node: ReactNode) => {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  await act(async () => root?.render(node));
};
const buttons = () => [...document.querySelectorAll("button")];
/** A button by its name, or a row by its name's start (its state follows it). */
const button = (name: string) => {
  const nameOf = (each: Element) =>
    each.getAttribute("aria-label") ?? each.textContent?.trim() ?? "";
  return (
    buttons().find((each) => nameOf(each) === name) ??
    buttons().find((each) => nameOf(each).startsWith(name))
  );
};
const press = (name: string) => act(async () => button(name)?.click());
/** The computers' lines, in order. */
const named = () =>
  [...document.querySelectorAll(".matter-computer-name")].map((line) => line.textContent);

test("with two computers each block is named, in the page's order, and a row opens on its own computer", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", towers);
  const peers = testPeers([studio, tower]);
  const win = peers.window(<ProjectsSidebar shown={{}} open={undefined} create={() => {}} />);
  await draw(win.element);
  expect(named()).toEqual(["studio", "tower"]);
  expect(button("Apartment")).toBeDefined();
  expect(button("Benchmarks")).toBeDefined();
  await press("Benchmarks");
  expect(win.navigationRequests.at(-1)).toMatchObject({
    on: "tower",
    how: "navigate",
    view: "projects",
    params: { project: "p1" },
  });
});

test("a row of another computer's starts its chat there and opens it, and is deleted there alone, once asked", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", towers);
  const peers = testPeers([studio, tower]);
  const win = peers.window(<ProjectsSidebar shown={{}} open={undefined} create={() => {}} />);
  await draw(win.element);
  await press("New chat in Benchmarks");
  expect(tower.run.calls).toEqual([
    { service: "workspace", member: "startChat", input: { project: "p1" } },
  ]);
  expect(win.navigationRequests.at(-1)).toEqual({
    on: "tower",
    how: "navigate",
    view: "projects",
    params: { chat: "h9" },
  });
  await press("Options for Benchmarks");
  await press("Delete project…");
  expect(dialogTitle()).toBe("Delete project “Benchmarks” on tower?");
  expect(document.querySelector("[role=dialog]")?.textContent).toContain("/work/apartment");
  expect(tower.run.calls).toHaveLength(1);
  await press("Delete");
  expect(tower.run.calls.slice(1)).toEqual([
    { service: "workspace", member: "deleteProject", input: { project: "p1" } },
  ]);
  expect(studio.run.calls).toEqual([]);
});

test("with the same project IDs on both, the current row is the window's own computer's, and a row's Edit edits its own", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", towers);
  await draw(
    testPeers([studio, tower]).window(
      <ProjectsSidebar shown={{ project: "p1" }} open="p1" create={() => {}} />,
    ).element,
  );
  const current = [...document.querySelectorAll("[aria-current=page]")].map((row) =>
    ["studio", "tower"].find((name) => blockOf(name)?.contains(row)),
  );
  expect(current).toEqual(["studio"]);
  await press("Options for Benchmarks");
  await press("Edit project…");
  const name = document.querySelector<HTMLInputElement>("[role=dialog] input");
  expect(name?.value).toBe("Benchmarks");
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setValue?.call(name, "Bench");
    name?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press("Save");
  expect(tower.run.calls).toEqual([
    {
      service: "workspace",
      member: "editProject",
      input: expect.objectContaining({ project: "p1", name: "Bench" }),
    },
  ]);
  expect(studio.run.calls).toEqual([]);
});

test("a computer joining leaves a form open on another as it was", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", towers);
  await sidebarOver([studio, { ...tower, reached: false }]);
  await press("Options for Apartment");
  await press("Edit project…");
  expect(dialogTitle()).toBe("Edit project");
  await sidebarOver([studio, tower]);
  expect(dialogTitle()).toBe("Edit project");
  expect(document.querySelector<HTMLInputElement>("[role=dialog] input")?.value).toBe("Apartment");
});

test("with one computer nothing is named", async () => {
  await draw(
    testPeers([computer("studio", store)]).window(
      <ProjectsSidebar shown={{}} open={undefined} create={() => {}} />,
    ).element,
  );
  expect(named()).toEqual([]);
  expect(button("Apartment")).toBeDefined();
});

test("New project names the computer it makes the project on while several are listed", async () => {
  const place = (computers: Parameters<typeof testPeers>[0]) =>
    draw(testPeers(computers).window(<Placed params={{}} />).element);
  await place([computer("studio", store), computer("tower", towers)]);
  await press("New project");
  expect(document.querySelector("[role=dialog] h2")?.textContent).toBe("New project · studio");
  act(() => root?.unmount());
  root = undefined;
  await place([computer("studio", store)]);
  await press("New project");
  expect(document.querySelector("[role=dialog] h2")?.textContent).toBe("New project");
});

/** A drag event on `element`, carrying a project's drag: whether a handler took it. */
const dragOn = async (element: Element | null | undefined, type: string) => {
  const data = new Map([[PROJECT_DRAG, ""]]);
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      get types() {
        return [...data.keys()];
      },
      setData: (kind: string, value: string) => void data.set(kind, value),
      getData: (kind: string) => data.get(kind) ?? "",
      files: [],
      effectAllowed: "uninitialized",
    },
  });
  await act(async () => element?.dispatchEvent(event));
  return event.defaultPrevented;
};
/** A computer's name line, as the kit's OnEach draws it, and its block, the element after it. */
const lineOf = (name: string) =>
  [...document.querySelectorAll(".matter-computer-line")].find(
    (line) => line.querySelector(".matter-computer-name")?.textContent === name,
  );
const blockOf = (name: string) => lineOf(name)?.nextElementSibling;

test("a block whose projects are all in sections has its own No section target while one of them drags, and another computer's takes none of it", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", {
    ...towers,
    sections: [{ id: "s1", name: "Lab" }],
    projects: towers.projects.map((project) => ({ ...project, section: "s1" })),
  });
  await draw(
    testPeers([studio, tower]).window(
      <ProjectsSidebar shown={{}} open={undefined} create={() => {}} />,
    ).element,
  );
  await dragOn(button("Benchmarks"), "dragstart");
  const target = [...(lineOf("tower")?.querySelectorAll("[data-section='']") ?? [])].find(
    (each) => each.textContent === "No section",
  );
  expect(target).toBeDefined();
  expect(lineOf("studio")?.textContent).not.toContain("No section");
  expect(await dragOn(blockOf("studio")?.querySelector("[data-section]"), "dragover")).toBe(false);
  expect(await dragOn(target, "dragover")).toBe(true);
  await dragOn(target, "drop");
  expect(tower.run.calls).toEqual([
    {
      service: "workspace",
      member: "moveProject",
      input: { project: "p1", section: null, before: null },
    },
  ]);
  expect(studio.run.calls).toEqual([]);
});

const sidebarOver = (computers: Parameters<typeof testPeers>[0]) =>
  draw(
    testPeers(computers).window(<ProjectsSidebar shown={{}} open="p1" create={() => {}} />).element,
  );
/** The sidebar's parts in order: its head, then each computer's name. */
const parts = () =>
  [...(document.querySelector("nav")?.children ?? [])].flatMap((part) =>
    part.classList.contains("projects-find")
      ? ["head"]
      : part.classList.contains("matter-computer-line")
        ? [part.querySelector(".matter-computer-name")?.textContent]
        : [],
  );
const sectionText = (name: string) => blockOf(name)?.textContent ?? "";

test("the head is the sidebar's: first, above every computer's name", async () => {
  await sidebarOver([computer("studio", store), computer("tower", towers)]);
  expect(parts()).toEqual(["head", "studio", "tower"]);
  expect(blockOf("studio")?.querySelector(".projects-find")).toBeNull();
});

test("a computer whose live state isn't ready yet waits by itself and holds up no other's rows", async () => {
  const starting = computer("tower", towers);
  starting.run.set(projectsService.live, { ...live, ready: false });
  await sidebarOver([computer("studio", store), starting, computer("lab", towers)]);
  expect(parts()).toEqual(["head", "studio", "tower", "lab"]);
  expect(blockOf("tower")?.getAttribute("role")).toBe("status");
  expect(blockOf("lab")?.textContent).toContain("Benchmarks");
});

test("while the window's own computer's run has no entry yet, the head stays, its New project and New chat off, and the other computer's projects show under its name", async () => {
  const studio = { ...computer("studio", store), reached: false };
  await sidebarOver([studio, computer("tower", towers)]);
  expect(parts()).toEqual(["head", "tower"]);
  expect(button("New project")?.disabled).toBe(true);
  expect(button("New chat")?.disabled).toBe(true);
  expect(sectionText("tower")).toContain("Benchmarks");
  expect(document.querySelector("nav")?.textContent).not.toContain("Apartment");
});

test("a computer joining or leaving leaves the others' blocks as they were: an open delete ask stays", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", towers);
  await sidebarOver([studio, { ...tower, reached: false }]);
  await press("Options for Apartment");
  await press("Delete project…");
  expect(document.querySelector("[role=dialog]")).not.toBeNull();
  await sidebarOver([studio, tower]);
  expect(document.querySelector("[role=dialog]")).not.toBeNull();
  await sidebarOver([studio, { ...tower, reached: false }]);
  expect(document.querySelector("[role=dialog]")).not.toBeNull();
});

/** The window's place over `computers`, the first the window's computer. */
const placeOver = (computers: Parameters<typeof testPeers>[0], params = {}) => {
  const peers = testPeers(computers);
  const win = peers.window(<Placed params={params} />);
  return draw(win.element).then(() => win);
};
const dialogTitle = () => document.querySelector("[role=dialog] h2")?.textContent;

test("New project and the page's Edit close when the window moves to another computer, never acting there", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", towers);
  await placeOver([studio, tower], { project: "p1" });
  await press("New project");
  expect(dialogTitle()).toBe("New project · studio");
  await placeOver([tower, studio], { project: "p1" });
  expect(dialogTitle()).toBeUndefined();
  await press("Edit project");
  expect(dialogTitle()).toBe("Edit project");
  await placeOver([studio, tower], { project: "p1" });
  expect(dialogTitle()).toBeUndefined();
  // What it read to draw them, and nothing written.
  const writes = [studio.run.calls, tower.run.calls]
    .flat()
    .map((call) => call.member)
    .filter((member) => /^(create|edit)Project$/.test(member));
  expect(writes).toEqual([]);
});

test("the project a window last showed is remembered per computer: moved to another, it opens that one's", async () => {
  const studio = computer("studio", store);
  // The same IDs there, its newest being p1.
  const tower = computer("tower", { ...towers, projects: [...towers.projects].reverse() });
  await placeOver([studio, tower], { project: "p2" });
  const moved = await placeOver([tower, studio], {});
  expect(moved.navigationRequests.at(-1)).toMatchObject({
    view: "projects",
    params: { project: "p1" },
  });
});

test("a block's ask closes, saying why, when its computer goes away, and the notice goes when it is back", async () => {
  const studio = computer("studio", store);
  const tower = computer("tower", towers);
  await sidebarOver([studio, tower]);
  await press("Options for Benchmarks");
  await press("Delete project…");
  expect(dialogTitle()).toContain("Benchmarks");
  await sidebarOver([studio, { ...tower, reached: false }]);
  expect(dialogTitle()).toBeUndefined();
  expect(document.querySelector("nav")?.textContent).toContain(
    "tower went away: what it was asking is closed.",
  );
  expect(tower.run.calls).toEqual([]);
  // Back, by the same on (its Projects for the page's life), the notice goes.
  await sidebarOver([studio, tower]);
  expect(document.querySelector("nav")?.textContent).not.toContain("went away");
});

test("a Delete ask names the computer it deletes on while several are listed", async () => {
  await sidebarOver([computer("studio", store), computer("tower", towers)]);
  await press("Options for Benchmarks");
  await press("Delete project…");
  expect(dialogTitle()).toBe("Delete project “Benchmarks” on tower?");
  await press("Cancel");
  await sidebarOver([computer("studio", store)]);
  await press("Options for Apartment");
  await press("Delete project…");
  expect(dialogTitle()).toBe("Delete project “Apartment”?");
});

test("Find shows each computer's matches, and a named computer with none shows nothing", async () => {
  await sidebarOver([computer("studio", store), computer("tower", towers)]);
  const find = document.querySelector<HTMLInputElement>("input[type=search], [role=searchbox]");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(find, "bench");
    find?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(blockOf("tower")?.textContent).toContain("Benchmarks");
  expect(blockOf("studio")?.textContent ?? "").not.toContain("No matches");
});

test("while the window's own computer isn't reached, its entry kept, New project and the head's New chat are off, and on again once it is back", async () => {
  const peers = testPeers([computer("studio", store), computer("tower", towers)]);
  await draw(peers.window(<ProjectsSidebar shown={{}} open="p1" create={() => {}} />).element);
  expect(button("New project")?.disabled).toBe(false);
  let back = () => {};
  await act(async () => {
    back = peers.away("studio");
  });
  expect(button("Apartment")).toBeDefined();
  expect(button("New project")?.disabled).toBe(true);
  expect(button("New chat")?.disabled).toBe(true);
  await act(async () => back());
  expect(button("New project")?.disabled).toBe(false);
  expect(button("New chat")?.disabled).toBe(false);
});

/** tower with Benchmarks and the rest in a section, Lab. */
const sectioned: Store = {
  ...towers,
  sections: [{ id: "s1", name: "Lab" }],
  projects: towers.projects.map((project) => ({ ...project, section: "s1" })),
};
/** The sidebar over studio, the window's own, and tower, with what the head's
 * New project was asked for counted. */
const studioAndTower = async (tower: Store = sectioned) => {
  const computers = [computer("studio", store), computer("tower", tower)] as const;
  const peers = testPeers([...computers], { views });
  const asked = { created: 0 };
  const win = peers.window(
    <ProjectsSidebar
      shown={{ project: "p1" }}
      open="p1"
      create={() => {
        asked.created += 1;
      }}
    />,
    { at: { view: "projects", params: {} } },
  );
  await draw(win.element);
  const away = async (name: string) => {
    let back = () => {};
    await act(async () => {
      back = peers.away(name);
    });
    return () => act(async () => back());
  };
  return { peers, win, asked, away, studio: computers[0].run, tower: computers[1].run };
};
/** What a computer's block offers, by its names. */
const offeredIn = (name: string) =>
  [...(blocksOf(name) ?? [])]
    .flatMap((part) => [...part.querySelectorAll("button")])
    .map((each) => each.getAttribute("aria-label") ?? each.textContent?.trim() ?? "");
/** Each part of a computer's block: what follows its name line, to the next. */
const blocksOf = (name: string) => {
  const found: Element[] = [];
  let next = lineOf(name)?.nextElementSibling;
  while (next && !next.classList.contains("matter-computer-line")) {
    found.push(next);
    next = next.nextElementSibling;
  }
  return found;
};
const findFor = (words: string) => {
  const find = document.querySelector<HTMLInputElement>("input[type=search], [role=searchbox]");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(find, words);
  return act(async () => find?.dispatchEvent(new Event("input", { bubbles: true })));
};
/** The right-click menu's items of the row `name`. */
const menuOf = async (name: string) => {
  await act(async () =>
    button(name)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
  );
  return [...document.querySelectorAll("[role=menuitem]")].map((each) => each.textContent);
};

test("each computer's heading makes a project on it: the window's own by its form, another's there", async () => {
  const { win, asked } = await studioAndTower();
  expect(
    buttons()
      .map((each) => each.getAttribute("aria-label"))
      .filter((name) => name?.startsWith("New project")),
  ).toEqual(["New project", "New project on studio", "New project on tower"]);
  expect(button("Run on")).toBeUndefined();
  await press("New project on studio");
  expect([asked.created, win.navigationRequests]).toEqual([1, []]);
  await press("New project on tower");
  expect(asked.created).toBe(1);
  expect(win.navigationRequests).toEqual([
    { on: "tower", how: "navigate", view: "projects", params: { new: true } },
  ]);
});

test("a heading's No section target and its New project are there together while a project drags", async () => {
  await studioAndTower();
  await dragOn(button("Benchmarks"), "dragstart");
  expect(lineOf("tower")?.textContent).toContain("No section");
  expect(lineOf("tower")?.contains(button("New project on tower") ?? null)).toBe(true);
  expect(lineOf("studio")?.textContent).not.toContain("No section");
});

test("an away computer's projects stay as last read and only open and fold", async () => {
  const { win, away } = await studioAndTower();
  const alive = offeredIn("tower");
  const back = await away("tower");
  expect(offeredIn("tower")).toEqual(alive.filter((name) => !/^(New chat|Options for)/.test(name)));
  expect(offeredIn("tower")).toEqual(
    expect.arrayContaining([expect.stringMatching(/^Lab/), expect.stringMatching(/^Benchmarks/)]),
  );
  expect(button("New project on tower")).toBeUndefined();
  expect(button("New project on studio")).toBeDefined();
  expect(button("New project")?.disabled).toBe(false);
  expect(await menuOf("Benchmarks")).toEqual([]);
  expect(await menuOf("Lab")).toEqual([]);
  expect(button("Benchmarks")?.draggable).toBe(false);
  await press("Benchmarks");
  expect(win.navigationRequests.at(-1)).toEqual({
    on: "tower",
    how: "navigate",
    view: "projects",
    params: { project: "p1" },
  });
  await back();
  expect(offeredIn("tower")).toEqual(alive);
  expect(button("Benchmarks")?.draggable).toBe(true);
});

test("the window's own computer away, its projects and their chats open and nothing more is offered on them", async () => {
  const { win, away } = await studioAndTower();
  const [alive, others] = [offeredIn("studio"), offeredIn("tower")];
  expect(alive.some((name) => name.startsWith("Options for chat"))).toBe(true);
  expect(await menuOf("Apartment")).not.toEqual([]);
  const back = await away("studio");
  expect(document.querySelector("[role=menuitem]")).toBeNull();
  expect(offeredIn("studio")).toEqual(
    alive.filter((name) => !/^(New chat|Options for)/.test(name)),
  );
  expect(offeredIn("tower")).toEqual(others);
  expect(button("New project on studio")).toBeUndefined();
  expect(button("New project on tower")).toBeDefined();
  expect(await menuOf("Kitchen budget")).toEqual([]);
  await press("Kitchen budget");
  expect(win.navigationRequests.at(-1)).toMatchObject({ on: "studio", params: { chat: "h1" } });
  await back();
  expect(offeredIn("studio")).toEqual(alive);
});

test("with one computer, away or not, its rows are as they were", async () => {
  const peers = testPeers([computer("studio", store)], { views });
  await draw(
    peers.window(<ProjectsSidebar shown={{ project: "p1" }} open="p1" create={() => {}} />, {
      at: { view: "projects", params: {} },
    }).element,
  );
  const names = () => buttons().map((each) => each.getAttribute("aria-label") ?? each.textContent);
  const alive = names();
  expect(alive).not.toContain("New project on studio");
  await act(async () => void peers.away("studio"));
  expect(names()).toEqual(alive);
  expect(await menuOf("Apartment")).not.toEqual([]);
});

test("a block's ask closes, saying why, when its computer goes away with its projects kept; the window's own stays", async () => {
  const { away, tower } = await studioAndTower();
  await press("Options for Benchmarks");
  await press("Delete project…");
  expect(dialogTitle()).toContain("Benchmarks");
  const back = await away("tower");
  expect(dialogTitle()).toBeUndefined();
  expect(document.querySelector("nav")?.textContent).toContain(
    "tower went away: what it was asking is closed.",
  );
  expect(tower.calls).toEqual([]);
  await back();
  expect(dialogTitle()).toBeUndefined();
  expect(document.querySelector("nav")?.textContent).not.toContain("went away");
  // As before: Matter's line over the window says the window's own is away.
  await press("Options for Apartment");
  await press("Edit project…");
  await away("studio");
  expect(dialogTitle()).toBe("Edit project");
});

test("Find looks on the reached computers alone", async () => {
  const { away, tower, studio } = await studioAndTower();
  const back = await away("tower");
  await findFor("bench");
  expect(document.querySelector("nav")?.textContent).not.toContain("Benchmarks");
  expect(tower.calls).toEqual([]);
  expect(studio.calls.map(({ member }) => member)).toEqual(["search"]);
  await back();
  expect(document.querySelector("nav")?.textContent).toContain("Benchmarks");
});

test("a computer away before its live state was read has the kit's line alone, with no wait that can't end", async () => {
  const starting = computer("tower", towers);
  starting.run.set(projectsService.live, { ...live, ready: false });
  const peers = testPeers([computer("studio", store), starting], { views });
  await draw(
    peers.window(<ProjectsSidebar shown={{}} open={undefined} create={() => {}} />).element,
  );
  await act(async () => void peers.away("tower"));
  expect(blocksOf("tower").map((part) => part.textContent)).toEqual(["Can't reach tower now."]);
});

/** The sidebar in the hand over `computers`, and what its bar leads with. */
const inHand = async (computers: Parameters<typeof testPeers>[0]) => {
  page.hand = true;
  const phone = testFrame({ hand: true });
  const win = testPeers(computers, { views }).window(
    <ProjectsSidebar shown={{}} open={undefined} create={() => {}} />,
    { at: { view: "projects", params: {} } },
  );
  await draw(phone.wrap(win.element));
  return { win, lead: () => phone.actions().dock };
};
const none: Store = { ...store, projects: [], conversations: [] };
const WHAT = "A project is a folder";

test("in the hand another computer with no project is listed for its New project, and the window's own isn't: the bar has its", async () => {
  const { win } = await inHand([computer("studio", store), computer("tower", none)]);
  expect(named()).toEqual(["studio", "tower"]);
  await press("New project on tower");
  expect(win.navigationRequests).toEqual([
    { on: "tower", how: "navigate", view: "projects", params: { new: true } },
  ]);
  act(() => root?.unmount());
  root = undefined;
  await inHand([computer("studio", none), computer("tower", towers)]);
  expect(named()).toEqual(["tower"]);
});

test("in the hand the list says what a project is, New project its next step, only once every computer has answered that it has none", async () => {
  const waiting = await inHand([
    computer("studio", none),
    { ...computer("tower", towers), reached: false },
  ]);
  expect(document.body.textContent).not.toContain(WHAT);
  expect(waiting.lead()).toMatchObject({ label: "New project", quiet: true });
  act(() => root?.unmount());
  root = undefined;
  const answered = await inHand([computer("studio", none), computer("tower", none)]);
  expect(document.body.textContent).toContain(WHAT);
  expect(answered.lead()?.quiet).toBeUndefined();
});

test("at the desk the sidebar never says what a project is", async () => {
  await sidebarOver([{ ...computer("studio", store), reached: false }]);
  expect(document.querySelector("nav")?.textContent).not.toContain(WHAT);
});
